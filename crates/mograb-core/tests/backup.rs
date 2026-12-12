// SPDX-License-Identifier: GPL-3.0-only
use mograb_core::{backup, config::Paths, storage::Database};
use std::fs;

#[tokio::test]
async fn backup_open_wal_restore_without_overwriting() {
    let dir = tempfile::tempdir().unwrap();
    let paths = Paths::from_root(dir.path().join("原始 data"));
    paths.ensure().unwrap();
    let db = Database::open(&paths.database).await.unwrap();
    db.init_schema().await.unwrap();
    fs::write(&paths.config_file, "[logging]\nlevel = 'WARN'").unwrap();
    fs::write(&paths.token_file, "private").unwrap();
    fs::create_dir(paths.sources_dir.join("example")).unwrap();
    fs::write(
        paths.sources_dir.join("example/source.yaml"),
        include_str!("../../../tests/fixtures/example-source/source.yaml"),
    )
    .unwrap();
    fs::write(paths.covers_dir.join("b.jpg"), b"cover").unwrap();
    sqlx::raw_sql("INSERT INTO sources(id,name,version,installed_at,updated_at) VALUES('example','Example','1','now','now');
    INSERT INTO books(id,source_id,source_book_id,title,cover_path,created_at,updated_at) VALUES('b','example','1','测试','covers/b.jpg','now','now');
    INSERT INTO chapters(id,book_id,identity_key,title,url,content,created_at,updated_at) VALUES('c','b','1','第一章','url','原文','now','now');
    INSERT INTO settings(key,value,updated_at) VALUES('reader','progress','now');
    INSERT INTO tasks(id,type,status,created_at) VALUES('t','download_book','pending','now');").execute(db.pool()).await.unwrap();
    let archive = dir.path().join("中文 书架.mgbak");
    let stats = backup::create(&paths, &archive).await.unwrap();
    assert_eq!((stats.books, stats.chapters, stats.sources), (1, 1, 1));
    assert!(backup::create(&paths, &archive).await.is_err());
    assert!(backup::restore(&archive, &paths.root).await.is_err());
    let new = Paths::from_root(dir.path().join("restored"));
    assert!(
        backup::restore(&paths.config_file, &new.root)
            .await
            .is_err()
    );
    assert!(!new.root.exists());
    backup::restore(&archive, &new.root).await.unwrap();
    assert!(!new.token_file.exists());
    for file in ["config.toml", "sources/example/source.yaml", "covers/b.jpg"] {
        assert_eq!(
            fs::read(paths.root.join(file)).unwrap(),
            fs::read(new.root.join(file)).unwrap()
        );
    }
    let restored = Database::open(new.database).await.unwrap();
    restored.init_schema().await.unwrap();
    let result: (String, String, i64) =
        sqlx::query_as("SELECT content,value,(SELECT count(*) FROM tasks) FROM chapters,settings")
            .fetch_one(restored.pool())
            .await
            .unwrap();
    assert_eq!(result, ("原文".into(), "progress".into(), 0));
    restored.dispose().await;
    db.dispose().await;
}

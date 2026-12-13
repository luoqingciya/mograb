// SPDX-License-Identifier: GPL-3.0-only
//! A backup is a standalone SQLite database. Only library tables are copied;
//! restore creates a fresh schema and never runs SQL supplied by the archive.
use crate::config::{CONFIG_FILENAME, Paths, load_settings};
use crate::domain::source::SOURCE_ID_RE;
use crate::source::load_source_file;
use serde::Serialize;
use sqlx::{Connection, SqliteConnection, sqlite::SqliteConnectOptions};
use std::{fs, path::Path};
use tempfile::NamedTempFile;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

#[derive(Debug, Serialize)]
pub struct Summary {
    pub books: i64,
    pub chapters: i64,
    pub sources: i64,
}

fn parent(path: &Path) -> &Path {
    path.parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."))
}

pub async fn create(paths: &Paths, output: &Path) -> Result<Summary> {
    if output.exists() {
        return Err("备份文件已存在，请更换文件名".into());
    }
    load_settings(Some(&paths.config_file))?;
    let tmp = NamedTempFile::new_in(parent(output))?;
    let summary = transfer(&paths.database, tmp.path(), paths, false).await?;
    tmp.persist_noclobber(output)?;
    Ok(summary)
}

pub async fn restore(input: &Path, destination: &Path) -> Result<Summary> {
    if destination.try_exists()? {
        return Err("恢复目标必须是尚不存在的新目录".into());
    }
    let stage = tempfile::tempdir_in(parent(destination))?;
    let paths = Paths::from_root(stage.path());
    paths.ensure()?;
    let summary = transfer(input, &paths.database, &paths, true).await?;
    load_settings(Some(&paths.config_file))?;
    if destination.try_exists()? {
        return Err("目标目录已存在".into());
    }
    fs::rename(stage.path(), destination)?;
    Ok(summary)
}

async fn transfer(input: &Path, output: &Path, paths: &Paths, restoring: bool) -> Result<Summary> {
    if !input.is_file() {
        return Err("找不到数据库或备份文件".into());
    }
    let mut db = SqliteConnection::connect_with(
        &SqliteConnectOptions::new()
            .filename(output)
            .create_if_missing(true)
            .foreign_keys(true)
            .pragma("trusted_schema", "OFF"),
    )
    .await?;
    sqlx::migrate!("./migrations").run(&mut db).await?;
    let mut source = url::Url::from_file_path(input.canonicalize()?).map_err(|_| "无效文件路径")?;
    source.set_query(Some("mode=ro"));
    sqlx::query("ATTACH DATABASE ? AS src")
        .bind(source.as_str())
        .execute(&mut db)
        .await?;
    let mut tx = db.begin().await?;
    if restoring {
        let version: i64 = sqlx::query_scalar("SELECT version FROM src.mograb_backup")
            .fetch_one(&mut *tx)
            .await?;
        if version != 1 {
            return Err("不支持此备份版本".into());
        }
        let check: String = sqlx::query_scalar("PRAGMA src.quick_check")
            .fetch_one(&mut *tx)
            .await?;
        if check != "ok" {
            return Err("备份完整性检查未通过".into());
        }
    } else {
        sqlx::raw_sql(
            "CREATE TABLE mograb_backup(version INTEGER NOT NULL);
            INSERT INTO mograb_backup VALUES (1);
            CREATE TABLE files(name TEXT PRIMARY KEY, data BLOB NOT NULL);",
        )
        .execute(&mut *tx)
        .await?;
    }
    sqlx::raw_sql(
        "INSERT INTO main.sources SELECT * FROM src.sources;
        INSERT INTO main.books SELECT * FROM src.books;
        INSERT INTO main.chapters SELECT * FROM src.chapters;
        INSERT INTO main.settings SELECT * FROM src.settings;",
    )
    .execute(&mut *tx)
    .await?;
    let ids: Vec<String> = sqlx::query_scalar("SELECT id FROM main.sources")
        .fetch_all(&mut *tx)
        .await?;
    let covers: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT cover_path FROM main.books WHERE cover_path IS NOT NULL",
    )
    .fetch_all(&mut *tx)
    .await?;
    let mut files = vec![CONFIG_FILENAME.to_owned()];
    for id in &ids {
        if !SOURCE_ID_RE.is_match(id) {
            return Err("书源 ID 无效".into());
        }
        files.push(format!("sources/{id}/source.yaml"));
    }
    for cover in covers {
        let name = cover.strip_prefix("covers/").ok_or("封面路径无效")?;
        if !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
            || !matches!(
                name.rsplit_once('.'),
                Some((_, "jpg" | "jpeg" | "png" | "gif" | "webp"))
            )
        {
            return Err("封面文件名无效".into());
        }
        files.push(cover);
    }
    for name in files {
        let path = paths.root.join(&name);
        if restoring {
            let data: Option<Vec<u8>> =
                sqlx::query_scalar("SELECT data FROM src.files WHERE name = ?")
                    .bind(&name)
                    .fetch_optional(&mut *tx)
                    .await?;
            if let Some(data) = data {
                fs::create_dir_all(parent(&path))?;
                fs::write(&path, data)?;
            } else if name.starts_with("sources/") {
                return Err(format!("备份缺少书源：{name}").into());
            }
        } else {
            if !path.try_exists()? && !name.starts_with("sources/") {
                continue;
            }
            if !path.canonicalize()?.starts_with(paths.root.canonicalize()?) {
                return Err(format!("文件位于数据目录外：{name}").into());
            }
            let data = fs::read(&path).map_err(|e| format!("读取 {name} 失败：{e}"))?;
            sqlx::query("INSERT INTO main.files(name,data) VALUES (?,?)")
                .bind(&name)
                .bind(data)
                .execute(&mut *tx)
                .await?;
        }
        if name.starts_with("sources/") {
            let spec = load_source_file(&path)?;
            if name != format!("sources/{}/source.yaml", spec.id) {
                return Err("书源文件与 ID 不匹配".into());
            }
        }
    }
    let summary = Summary {
        books: sqlx::query_scalar("SELECT count(*) FROM main.books")
            .fetch_one(&mut *tx)
            .await?,
        chapters: sqlx::query_scalar("SELECT count(*) FROM main.chapters")
            .fetch_one(&mut *tx)
            .await?,
        sources: ids.len() as i64,
    };
    tx.commit().await?;
    db.close().await?;
    Ok(summary)
}

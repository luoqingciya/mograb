// SPDX-License-Identifier: GPL-3.0-only
use super::{AppRuntime, default_data_dir, resolve_data_dir};
use mograb_core::backup::{self, Summary};
use mograb_core::config::get_paths;
use mograb_core::content::rules::Rules;
use mograb_core::storage::{Database, SettingsRepository, SqliteSettingsRepository};
use std::sync::Arc;
use std::{fs, path::PathBuf};

const LIBRARY: &str = "desktop.library.v1";
const MARKER: &str = ".desktop-library";

pub fn active_dir() -> PathBuf {
    let base = default_data_dir();
    if let Ok(name) = fs::read_to_string(base.join(MARKER))
        && let Some(id) = name.strip_prefix("restored-")
        && id.len() == 26
        && id.bytes().all(|b| b.is_ascii_alphanumeric())
        && get_paths(Some(&base.join(&name))).database.is_file()
    {
        return base.join(name);
    }
    base
}

async fn repo(runtime: &AppRuntime) -> Result<Arc<dyn SettingsRepository>, String> {
    if let Some(server) = runtime.server.lock().await.as_ref() {
        return Ok(Arc::clone(&server.state.app.preferences));
    }
    let paths = get_paths(Some(&resolve_data_dir()));
    if !paths.database.is_file() {
        return Err("外部服务的本地数据库不可用".into());
    }
    let db = Database::open(paths.database)
        .await
        .map_err(|e| e.to_string())?;
    Ok(Arc::new(SqliteSettingsRepository::new(db)))
}

#[tauri::command]
pub async fn library_state(
    runtime: tauri::State<'_, Arc<AppRuntime>>,
    value: Option<String>,
) -> Result<Option<String>, String> {
    let repo = repo(&runtime).await?;
    if let Some(value) = value {
        repo.set(LIBRARY, &value).await.map_err(|e| e.to_string())?;
        Ok(None)
    } else {
        repo.get(LIBRARY).await.map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn cleaning_rules(
    runtime: tauri::State<'_, Arc<AppRuntime>>,
    rules: Option<Rules>,
) -> Result<Rules, String> {
    let repo = repo(&runtime).await?;
    if let Some(rules) = rules {
        rules.save(repo.as_ref()).await.map_err(|e| e.to_string())?;
        Ok(rules)
    } else {
        Rules::load(repo.as_ref()).await.map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn preview_cleaning(rules: Rules, text: String) -> Result<String, String> {
    rules
        .compile()
        .and_then(|f| f.apply(&text))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_backup(file: PathBuf) -> Result<Summary, String> {
    if !file.is_absolute() {
        return Err("请输入完整备份文件路径".into());
    }
    tokio::task::spawn_blocking(move || {
        tauri::async_runtime::block_on(backup::create(&get_paths(Some(&resolve_data_dir())), &file))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn restore_backup(file: PathBuf) -> Result<String, String> {
    if !file.is_absolute() {
        return Err("请输入完整备份文件路径".into());
    }
    tokio::task::spawn_blocking(move || restore(file))
        .await
        .map_err(|e| e.to_string())?
}

fn restore(file: PathBuf) -> Result<String, String> {
    let base = default_data_dir();
    let name = format!("restored-{}", mograb_core::domain::ids::new_ulid());
    let destination = base.join(&name);
    let stats = tauri::async_runtime::block_on(backup::restore(&file, &destination))
        .map_err(|e| e.to_string())?;
    fs::write(base.join(MARKER), name).map_err(|e| e.to_string())?;
    Ok(format!(
        "已恢复 {} 本书、{} 章、{} 个书源到 {}。重启桌面端后切换。",
        stats.books,
        stats.chapters,
        stats.sources,
        destination.display()
    ))
}

#[tauri::command]
pub fn reset_library() -> Result<(), String> {
    match fs::remove_file(default_data_dir().join(MARKER)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

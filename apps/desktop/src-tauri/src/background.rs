// SPDX-License-Identifier: GPL-3.0-only
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{App, AppHandle, Manager, WebviewWindow, WindowEvent};
use tauri_plugin_notification::NotificationExt;

use std::time::Duration;

const TRAY_ID: &str = "mograb";

#[derive(Default)]
pub struct Background {
    close_to_tray: AtomicBool,
}

#[tauri::command]
pub async fn close_to_tray(app: AppHandle, enabled: bool) -> bool {
    let enabled = enabled && tray_available(app.clone()).await;
    app.state::<Background>()
        .close_to_tray
        .store(enabled, Ordering::Relaxed);
    enabled
}

#[tauri::command]
pub async fn tray_available(app: AppHandle) -> bool {
    if app.tray_by_id(TRAY_ID).is_none() {
        return false;
    }
    #[cfg(target_os = "linux")]
    return tokio::time::timeout(Duration::from_secs(2), linux_tray_visible())
        .await
        .is_ok_and(|result| result.unwrap_or(false));

    #[cfg(not(target_os = "linux"))]
    true
}

#[cfg(target_os = "linux")]
async fn linux_tray_visible() -> zbus::Result<bool> {
    let connection = zbus::Connection::session().await?;
    zbus::fdo::DBusProxy::new(&connection)
        .await?
        .name_has_owner("org.kde.StatusNotifierWatcher".try_into()?)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub fn follow_notification(app: AppHandle, message: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title("MoGrab · 自动追更")
        .body(message)
        .show()
        .map_err(|error| error.to_string())
}

pub fn setup(app: &App, window: &WebviewWindow) -> tauri::Result<()> {
    let app_handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(30)).await;
            let Some(window) = app_handle.get_webview_window("main") else {
                break;
            };
            #[cfg(target_os = "linux")]
            if app_handle
                .state::<Background>()
                .close_to_tray
                .load(Ordering::Relaxed)
                && !tray_available(app_handle.clone()).await
            {
                app_handle
                    .state::<Background>()
                    .close_to_tray
                    .store(false, Ordering::Relaxed);
                let _ = window.show();
            }
            let _ = window.eval("window.dispatchEvent(new Event('mograb-follow-tick'))");
        }
    });
    #[cfg(target_os = "linux")]
    if !indicator_library_available() {
        tracing::warn!("系统托盘缺少 AppIndicator 运行库");
        return Ok(());
    }
    let show = MenuItem::with_id(app, "show", "显示 MoGrab", true, None::<&str>)?;
    let check = MenuItem::with_id(app, "check-updates", "立即检查追更", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出 MoGrab", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &check, &quit])?;
    let Some(icon) = app.default_window_icon().cloned() else {
        return Ok(());
    };
    TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("MoGrab")
        .icon(icon)
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window
                        .show()
                        .and_then(|_| window.unminimize())
                        .and_then(|_| window.set_focus());
                }
            }
            "check-updates" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.eval("window.dispatchEvent(new Event('mograb-follow-now'))");
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;

    let main = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event
            && main
                .state::<Background>()
                .close_to_tray
                .load(Ordering::Relaxed)
            && main.hide().is_ok()
        {
            api.prevent_close();
        }
    });
    Ok(())
}

#[cfg(target_os = "linux")]
fn indicator_library_available() -> bool {
    [
        "libayatana-appindicator3.so.1",
        "libappindicator3.so.1",
        "libayatana-appindicator3.so",
        "libappindicator3.so",
    ]
    .iter()
    .any(|name| {
        // Check the same libraries used by tray-icon before it attempts to load
        // one. No symbols are called and the handle is immediately dropped.
        unsafe { libloading::Library::new(*name).is_ok() }
    })
}

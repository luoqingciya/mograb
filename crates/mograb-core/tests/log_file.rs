// SPDX-License-Identifier: GPL-3.0-only
#[test]
fn file_output_is_plain_even_when_logging_to_console() {
    let dir = tempfile::tempdir().unwrap();
    mograb_core::logging::configure_logging("info", Some(dir.path()), false, true);
    tracing::info!(workers = 4, "任务启动");
    let text = std::fs::read_to_string(dir.path().join("app.log")).unwrap();
    assert!(text.contains("任务启动"));
    assert!(text.contains("workers=4"));
    assert!(!text.contains('\x1b'));
}

//! TitanOS desktop runtime.
//!
//! Phase 2 boots the shell window; the Rust service crates register
//! their IPC commands with their phases per the 016 MVP roadmap:
//! monitoring-core ships `monitoring_collect` with Phase 5.

use std::sync::OnceLock;

use monitoring_core::SysinfoCollector;

/// Human-readable runtime version shared with the frontend.
pub const TITANOS_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Process-wide sysinfo collector (keeps CPU deltas between calls).
static COLLECTOR: OnceLock<SysinfoCollector> = OnceLock::new();

/// Collect one full system monitoring sample (Phase 5, 009 spec).
/// Returns the wire format the TypeScript desktop collector maps 1:1.
#[tauri::command]
fn monitoring_collect(process_limit: Option<usize>) -> monitoring_core::MonitoringSample {
    let collector = COLLECTOR.get_or_init(SysinfoCollector::new);
    collector.collect(process_limit.unwrap_or(15))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![monitoring_collect])
        .setup(|app| {
            let window = app
                .get_webview_window("main")
                .expect("TitanOS main window is configured in tauri.conf.json");
            window
                .set_title(&format!("TitanOS v{}", TITANOS_VERSION))
                .expect("window title applies");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("TitanOS shell window starts");
}

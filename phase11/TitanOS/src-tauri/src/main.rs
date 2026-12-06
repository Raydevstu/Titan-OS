// TitanOS desktop host entry point (Tauri 2.x).
// Prevents an additional console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    titanos::run()
}

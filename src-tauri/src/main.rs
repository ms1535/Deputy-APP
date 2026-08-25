// Keeps the console window from appearing behind the app on Windows, which is where this
// actually runs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    post_monitor_lib::run()
}

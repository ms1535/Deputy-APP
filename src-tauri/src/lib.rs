// The window is built here rather than declared in tauri.conf.json because the shim has to
// be installed as an initialization script, and that can only be set while the webview is
// being created. Everything else about the window is ordinary.

// Injected before post_monitor.html's own scripts run. See src/shim.js for what it fills in.
const SHIM: &str = include_str!("shim.js");

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("post_monitor.html".into()),
            )
            .title("Post Monitor -- JAK E5")
            .inner_size(1400.0, 950.0)
            .min_inner_size(900.0, 640.0)
            .resizable(true)
            .initialization_script(SHIM)
            .build()?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the post monitor wrapper");
}

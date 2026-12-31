mod overview;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![overview::get_overview])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

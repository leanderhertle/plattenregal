mod spotify;
mod update;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Merkt sich Größe, Vollbild und Bildschirm. Einmal auf den zweiten
        // Monitor gezogen, öffnet sich die App beim nächsten Start wieder dort.
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            spotify::spotify_login,
            spotify::spotify_token,
            spotify::spotify_logout,
            spotify::spotify_open_app,
            update::update_check,
            update::update_install
        ])
        .run(tauri::generate_context!())
        .expect("Plattenregal konnte nicht starten");
}

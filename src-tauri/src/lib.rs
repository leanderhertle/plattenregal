#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Merkt sich Größe, Vollbild und Bildschirm. Einmal auf den zweiten
        // Monitor gezogen, öffnet sich die App beim nächsten Start wieder dort.
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .run(tauri::generate_context!())
        .expect("Plattenregal konnte nicht starten");
}

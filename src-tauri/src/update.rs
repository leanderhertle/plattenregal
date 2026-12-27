//! Updates aus den GitHub-Releases. Installiert wird nur, was mit unserem Schlüssel signiert ist.

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle};
use tauri_plugin_updater::UpdaterExt;

#[derive(Serialize)]
pub struct Found {
    version: String,
    current: String,
    notes: String,
}

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<Found>, String> {
    let update = app.updater().map_err(text)?.check().await.map_err(text)?;
    Ok(update.map(|u| Found {
        version: u.version,
        current: u.current_version,
        notes: u.body.unwrap_or_default(),
    }))
}

/// Lädt und startet den Installer. Unter Windows beendet sich die App dabei, und der
/// Installer öffnet sie danach wieder. `progress` bekommt Prozentwerte von 0 bis 100.
#[tauri::command]
pub async fn update_install(app: AppHandle, progress: Channel<u8>) -> Result<(), String> {
    let update = app.updater().map_err(text)?.check().await.map_err(text)?;
    let update = update.ok_or("Du hast schon die neueste Version.")?;
    let mut done = 0u64;
    let mut shown = 0u8;
    update
        .download_and_install(
            |chunk, total| {
                done += chunk as u64;
                let percent = total.filter(|t| *t > 0).map_or(0, |t| (done * 100 / t).min(100) as u8);
                if percent != shown {
                    shown = percent;
                    let _ = progress.send(percent);
                }
            },
            || {},
        )
        .await
        .map_err(text)?;
    app.restart()
}

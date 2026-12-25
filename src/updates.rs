use std::time::Duration;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

#[derive(Default)]
pub struct InstallLock(Mutex<()>);

async fn available_update(
    app: &AppHandle,
    timeout: Duration,
) -> tauri_plugin_updater::Result<Option<Update>> {
    app.updater_builder()
        .timeout(timeout)
        .build()?
        .check()
        .await
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    available_update(&app, Duration::from_secs(15))
        .await
        .map(|update| update.map(|update| update.version))
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    state: State<'_, InstallLock>,
    version: String,
) -> Result<(), String> {
    let _lock = state
        .0
        .try_lock()
        .map_err(|_| "An update is already running")?;
    let mut update = available_update(&app, Duration::from_secs(15))
        .await
        .map_err(|err| err.to_string())?
        .filter(|update| update.version == version)
        .ok_or("The available version changed. Check for updates again.")?;
    update.timeout = Some(Duration::from_secs(180));
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|err| err.to_string())?;
    app.restart()
}

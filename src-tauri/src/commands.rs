//! What the page may call. Each command is declared in `build.rs` and allowed
//! in `capabilities/main.json`; its input is typed, and checked again by the
//! code that uses it.

use std::path::PathBuf;
use std::sync::Arc;

use serde::Deserialize;
use tauri::ipc::{Channel, Response};
use tauri::{State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};

use crate::app::{Event, FolderView, Lume, RecentFolder, reveal_failed};
use crate::error::{AppError, AppResult};
use crate::jobs::{JobRequest, JobStart};
use crate::preset_store::StoredPreset;
use crate::presets::PresetDraft;
use crate::window::test_profile;

type App<'a> = State<'a, Arc<Lume>>;

/// Runs slow work off the threads that answer the page.
async fn blocking<T: Send + 'static>(
    app: App<'_>,
    work: impl FnOnce(&Arc<Lume>) -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    let app = app.inner().clone();
    tauri::async_runtime::spawn_blocking(move || work(&app)).await.map_err(AppError::internal)?
}

#[derive(Deserialize)]
pub struct UnsavedInput {
    unsaved: bool,
}

#[derive(Deserialize)]
pub struct IdInput {
    id: String,
}

#[derive(Deserialize)]
pub struct CubeInput {
    sha256: String,
}

#[derive(Deserialize)]
pub struct PathInput {
    path: String,
}

#[derive(Deserialize)]
pub struct RevealInput {
    path: String,
    subfolder: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobIdInput {
    job_id: String,
}

/// The answer to a dialog in the tests: the path in a file they write (empty: canceled). Only
/// with a throwaway profile.
fn scripted_pick() -> Option<Option<PathBuf>> {
    test_profile()?;
    let answer = std::fs::read_to_string(std::env::var_os("LUME_PICK_FILE")?).unwrap_or_default();
    Some(Some(answer.trim()).filter(|a| !a.is_empty()).map(PathBuf::from))
}

/// Opens a system dialog. None if canceled.
async fn pick(
    window: WebviewWindow,
    title: &str,
    show: impl FnOnce(FileDialogBuilder<tauri::Wry>) -> Option<tauri_plugin_dialog::FilePath>
    + Send
    + 'static,
) -> AppResult<Option<PathBuf>> {
    if let Some(answer) = scripted_pick() {
        return Ok(answer);
    }
    let dialog = window.dialog().file().set_parent(&window).set_title(title);
    let chosen = tauri::async_runtime::spawn_blocking(move || show(dialog)).await;
    let chosen = chosen.map_err(AppError::internal)?;
    chosen.map(|path| path.into_path().map_err(AppError::internal)).transpose()
}

#[tauri::command]
pub fn events_subscribe(app: App, events: Channel<Event>) {
    app.subscribe(events);
}

/// Whether closing the window now would lose changes of the preset editor.
#[tauri::command]
pub fn window_unsaved(app: App, input: UnsavedInput) {
    app.set_unsaved(input.unsaved);
}

/// The page is asking the person whether to close the window.
#[tauri::command]
pub fn window_close_asked(app: App) {
    app.close_asked();
}

/// The person said yes: closes without asking again.
#[tauri::command]
pub fn window_close(window: WebviewWindow) -> AppResult<()> {
    window.destroy().map_err(AppError::internal)
}

#[tauri::command]
pub async fn presets_list(app: App<'_>) -> AppResult<Vec<StoredPreset>> {
    blocking(app, |app| Ok(app.presets.list())).await
}

/// Creates (no id) or updates one of the person's presets.
#[tauri::command]
pub async fn presets_save(app: App<'_>, input: PresetDraft) -> AppResult<StoredPreset> {
    blocking(app, |app| app.presets.save(input)).await
}

#[tauri::command]
pub async fn presets_delete(app: App<'_>, input: IdInput) -> AppResult<()> {
    blocking(app, move |app| app.presets.remove(&input.id)).await
}

/// Opens the file dialog for a .cube LUT and creates a preset from it. Null if canceled.
#[tauri::command]
pub async fn presets_import_cube(
    app: App<'_>,
    window: WebviewWindow,
) -> AppResult<Option<StoredPreset>> {
    let show = |d: FileDialogBuilder<_>| d.add_filter("LUT 3D", &["cube"]).blocking_pick_file();
    let Some(file) = pick(window, "Importar LUT .cube", show).await? else { return Ok(None) };
    blocking(app, move |app| app.presets.import_cube(&file).map(Some)).await
}

/// The LUT of an imported cube, for the live preview (`Cube::to_bytes`).
#[tauri::command]
pub async fn presets_cube(app: App<'_>, input: CubeInput) -> AppResult<Response> {
    let cube = move |app: &Arc<Lume>| app.presets.load_cube(&input.sha256);
    blocking(app, move |app| cube(app).map(|cube| Response::new(cube.to_bytes()))).await
}

/// Opens the system folder dialog and reads the chosen folder. Null if canceled.
#[tauri::command]
pub async fn folder_pick(app: App<'_>, window: WebviewWindow) -> AppResult<Option<FolderView>> {
    let show = FileDialogBuilder::blocking_pick_folder;
    let Some(folder) = pick(window, "Escolha a pasta com as fotos", show).await? else {
        return Ok(None);
    };
    blocking(app, move |app| app.open_picked(&folder).map(Some)).await
}

#[tauri::command]
pub async fn folder_open(app: App<'_>, input: PathInput) -> AppResult<FolderView> {
    blocking(app, move |app| app.open(&input.path)).await
}

#[tauri::command]
pub fn folder_recent(app: App) -> Vec<RecentFolder> {
    app.recent()
}

#[tauri::command]
pub async fn folder_forget(app: App<'_>, input: PathInput) -> AppResult<Vec<RecentFolder>> {
    blocking(app, move |app| app.forget(&input.path)).await
}

/// Shows the folder (or an output folder inside it) in the system file manager.
#[tauri::command]
pub async fn folder_reveal(app: App<'_>, input: RevealInput) -> AppResult<()> {
    blocking(app, move |app| {
        let folder = app.folder_to_reveal(&input.path, input.subfolder.as_deref())?;
        tauri_plugin_opener::open_path(folder, None::<&str>).map_err(|_| reveal_failed())
    })
    .await
}

/// The folder the app was launched with ("Abrir no Lume", `lume <pasta>`), once.
#[tauri::command]
pub async fn folder_launch(app: App<'_>) -> AppResult<Option<FolderView>> {
    blocking(app, |app| app.open_launched()).await
}

/// Gives up on the folder being opened, if any.
#[tauri::command]
pub fn folder_cancel(app: App) {
    app.cancel_opening();
}

#[tauri::command]
pub fn folder_close(app: App) {
    app.close();
}

/// Bytes the previews take on disk.
#[tauri::command]
pub async fn previews_usage(app: App<'_>) -> AppResult<u64> {
    blocking(app, |app| app.previews_usage()).await
}

/// Removes the previews. Gives the bytes left.
#[tauri::command]
pub async fn previews_clear(app: App<'_>) -> AppResult<u64> {
    blocking(app, |app| app.clear_previews()).await
}

#[tauri::command]
pub async fn job_start(app: App<'_>, input: JobRequest) -> AppResult<JobStart> {
    blocking(app, move |app| app.start_job(&input)).await
}

/// False if the run is no longer going.
#[tauri::command]
pub fn job_cancel(app: App, input: JobIdInput) -> bool {
    app.cancel_job(&input.job_id)
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    /// Tauri checks the names in `build.rs` against the capability, but not against the handler.
    #[test]
    fn declares_allows_and_handles_the_same_commands() {
        let build = include_str!("../build.rs");
        let list =
            build.split_once("COMMANDS: &[&str] = &[").unwrap().1.split_once("];").unwrap().0;
        let mut declared: Vec<_> = list.split('"').skip(1).step_by(2).collect();

        let main = include_str!("main.rs");
        let list = main.split_once("generate_handler![").unwrap().1.split_once("]").unwrap().0;
        let names = list.split(',').map(str::trim).filter(|n| !n.is_empty());
        let mut handled: Vec<_> = names.map(|n| n.rsplit("::").next().unwrap()).collect();

        let capability: Value =
            serde_json::from_str(include_str!("../capabilities/main.json")).unwrap();
        let mut allowed: Vec<_> = capability["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p.as_str().unwrap().strip_prefix("allow-").unwrap().replace('-', "_"))
            .collect();

        declared.sort();
        handled.sort();
        allowed.sort();
        assert_eq!(declared, handled);
        assert_eq!(declared, allowed);
    }
}

//! Lume: applies photo presets to a whole folder. The page is in `src/renderer`.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod closing;
mod color;
mod commands;
mod cube;
mod error;
mod files;
mod folders;
mod images;
mod jobs;
mod launch;
mod manifest;
mod naming;
mod plan;
mod preset_store;
mod presets;
mod previews;
mod scan;
mod settings;
mod vips;
mod watcher;
mod window;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::http::{Response, header};
use tauri::{AppHandle, Manager, UriSchemeContext, UriSchemeResponder, WindowEvent, Wry};
use tokio::sync::Semaphore;

use app::Lume;

/// The tests run beside the user's own app, and each profile has one app at a time: the lock is
/// made from the identifier.
fn identifier(profile: Option<&Path>) -> Option<String> {
    let profile = files::sha256(profile?.to_string_lossy().to_lowercase().as_bytes());
    Some(format!("dev.diegonatalo.lume.test-{}", &profile[..16]))
}

/// Settings, presets and cache: the folder of the Electron version.
fn data_folder(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(match window::test_profile() {
        Some(profile) => profile,
        // Development never touches the data of the installed app.
        None if tauri::is_dev() => app.path().data_dir()?.join("lume").join("dev"),
        None => app.path().data_dir()?.join("lume"),
    })
}

/// Another launch ("Abrir no Lume" on another folder) hands its folder to this window.
fn second_launch(app: &AppHandle, args: &[String], cwd: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    if let Some(path) = launch::path_from_args(args, Path::new(cwd)) {
        app.state::<Arc<Lume>>().request_launch(path);
    }
}

/// Photos of the opened folders, for the page: `http://lume.localhost/<kind>/<hash>`.
fn serve_image(
    context: &UriSchemeContext<'_, Wry>,
    address: String,
    responder: UriSchemeResponder,
    slots: Arc<Semaphore>,
) {
    let app = context.app_handle().state::<Arc<Lume>>().inner().clone();
    tauri::async_runtime::spawn(async move {
        // A gallery asks for dozens at once: a few at a time, or they would fill the memory.
        let _slot = slots.acquire_owned().await;
        let image = tauri::async_runtime::spawn_blocking(move || {
            // The address holds the hash of the photo, but not of the preset's parameters.
            let cache = if address.starts_with("/after/") {
                "no-store"
            } else {
                "private, max-age=31536000, immutable"
            };
            app.image(&address).map(|image| (image, cache))
        });
        let response = match image.await.unwrap_or(Err(500)) {
            Ok((image, cache)) => Response::builder()
                .header(header::CONTENT_TYPE, "image/jpeg")
                .header(header::CACHE_CONTROL, cache)
                // The editor reads the pixels into WebGL.
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(image),
            Err(status) => Response::builder().status(status).body(vec![]),
        };
        responder.respond(response.expect("a valid response"));
    });
}

fn main() {
    let mut context = tauri::generate_context!();
    if let Some(identifier) = identifier(window::test_profile().as_deref()) {
        context.config_mut().identifier = identifier;
    }
    let slots = Arc::new(Semaphore::new(scan::worker_count()));
    tauri::Builder::default()
        // First, so a second launch ends before doing anything else.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            second_launch(app, &args, &cwd);
        }))
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol("lume", move |context, request, responder| {
            serve_image(&context, request.uri().path().to_owned(), responder, slots.clone());
        })
        .invoke_handler(tauri::generate_handler![
            window::window_zoom,
            commands::window_unsaved,
            commands::window_close_asked,
            commands::window_close,
            commands::events_subscribe,
            commands::presets_list,
            commands::presets_save,
            commands::presets_delete,
            commands::presets_import_cube,
            commands::presets_cube,
            commands::folder_pick,
            commands::folder_open,
            commands::folder_recent,
            commands::folder_forget,
            commands::folder_reveal,
            commands::folder_launch,
            commands::folder_cancel,
            commands::folder_close,
            commands::previews_usage,
            commands::previews_clear,
            commands::job_start,
            commands::job_cancel,
        ])
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            let launch = launch::path_from_args(&args, &std::env::current_dir()?);
            app.manage(Arc::new(Lume::new(&data_folder(app.handle())?, launch)));
            Ok(window::open(app.handle())?)
        })
        .on_window_event(|window, event| {
            let app = window.state::<Arc<Lume>>();
            match event {
                WindowEvent::CloseRequested { api, .. } if !app.request_close() => {
                    api.prevent_close();
                    // Closed from the taskbar, the window may not be in sight.
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
                WindowEvent::Destroyed => app.cancel_jobs(),
                _ => {}
            }
        })
        .run(context)
        .expect("error while running Lume");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_one_app_per_profile() {
        assert_eq!(identifier(None), None);
        let of = |path: &str| identifier(Some(Path::new(path))).unwrap();
        assert_eq!(of(r"C:\Temp\a"), of(r"c:\temp\A"));
        assert_ne!(of(r"C:\Temp\a"), of(r"C:\Temp\b"));
    }
}

//! The window and its hardening: no navigation away from the app, no new
//! windows, no browser permissions, no developer tools in the installed app.

use std::path::PathBuf;

use tauri::webview::{Color, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_PERMISSION_STATE_DENY;
use webview2_com::PermissionRequestedEventHandler;

use crate::error::{AppError, AppResult};

/// What wry turns off by default: passing any argument replaces its own.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// `--color-ink-950` of the page.
const BACKGROUND: Color = Color(0x0d, 0x0d, 0x10, 0xff);

/// Throwaway profile of the tests, so they never touch the user's data.
pub fn test_profile() -> Option<PathBuf> {
    std::env::var_os("LUME_USER_DATA_DIR").filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// The debugging port the E2E drives the app through, only with a throwaway profile. WebView2
/// ignores its own environment variable for this when the app is elevated, as in the CI.
fn browser_args(throwaway: bool, port: Option<&str>) -> String {
    match port.and_then(|p| p.parse::<u16>().ok()) {
        Some(port) if throwaway => format!("{BROWSER_ARGS} --remote-debugging-port={port}"),
        _ => BROWSER_ARGS.to_owned(),
    }
}

/// The app's own page: the dev server in development, the bundled files otherwise.
fn is_app_url(url: &Url, dev: bool) -> bool {
    match (url.scheme(), url.host_str(), url.port()) {
        ("http", Some("localhost"), Some(5193)) => dev,
        ("http", Some("tauri.localhost"), None) => !dev,
        _ => false,
    }
}

/// Links of the page open in the system browser, and only `https://` ones.
fn open_outside(url: &Url) {
    if url.scheme() == "https"
        && let Err(e) = tauri_plugin_opener::open_url(url, None::<&str>)
    {
        eprintln!("[window] could not open the link: {e}");
    }
}

/// No camera, microphone, notifications, geolocation…: the app needs none. Also no browser menu.
fn harden(window: &WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        // SAFETY: plain WebView2 calls, on the thread that owns the webview.
        let hardened = unsafe {
            webview.controller().CoreWebView2().and_then(|core| {
                core.Settings()?.SetAreDefaultContextMenusEnabled(false)?;
                let deny = PermissionRequestedEventHandler::create(Box::new(|_, args| {
                    args.map_or(Ok(()), |a| a.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY))
                }));
                core.add_PermissionRequested(&deny, &mut 0)
            })
        };
        if let Err(e) = hardened {
            eprintln!("[window] hardening failed: {e}");
        }
    })
}

/// The size of the page. The browser's own shortcuts are off, so the page asks for it.
#[tauri::command]
pub fn window_zoom(window: WebviewWindow, factor: f64) -> AppResult<()> {
    window.set_zoom(allowed_zoom(factor)).map_err(AppError::internal)
}

fn allowed_zoom(factor: f64) -> f64 {
    if factor.is_finite() { factor.clamp(0.5, 2.0) } else { 1.0 }
}

pub fn open(app: &AppHandle) -> tauri::Result<()> {
    let profile = test_profile();
    let port = std::env::var("LUME_DEBUG_PORT").ok();
    let args = browser_args(profile.is_some(), port.as_deref());
    let data = match profile {
        Some(dir) => dir.join("webview"),
        None => app.path().app_local_data_dir()?,
    };
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Lume")
        .inner_size(1280.0, 840.0)
        .min_inner_size(640.0, 480.0)
        .center()
        .background_color(BACKGROUND)
        .data_directory(data)
        .additional_browser_args(&args)
        .browser_accelerator_keys(false)
        .general_autofill_enabled(false)
        // Shown once the page is drawn, so it never flashes white.
        .visible(false)
        .on_navigation(|url| is_app_url(url, tauri::is_dev()))
        .on_new_window(|url, _| {
            open_outside(&url);
            NewWindowResponse::Deny
        })
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Finished {
                let _ = window.show();
            }
        })
        .build()?;
    harden(&window)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn trusted(url: &str, dev: bool) -> bool {
        is_app_url(&Url::parse(url).unwrap(), dev)
    }

    #[test]
    fn opens_the_debugging_port_only_with_a_throwaway_profile() {
        assert!(browser_args(true, Some("9333")).ends_with(" --remote-debugging-port=9333"));
        assert_eq!(browser_args(false, Some("9333")), BROWSER_ARGS);
        assert_eq!(browser_args(true, None), BROWSER_ARGS);
        assert_eq!(browser_args(true, Some("9333 --no-sandbox")), BROWSER_ARGS);
    }

    #[test]
    fn keeps_the_zoom_within_reason() {
        assert_eq!([0.0, 1.25, 50.0, f64::NAN].map(allowed_zoom), [0.5, 1.25, 2.0, 1.0]);
    }

    #[test]
    fn trusts_only_the_bundled_page_in_the_installed_app() {
        assert!(trusted("http://tauri.localhost/index.html", false));
        for bad in [
            "https://example.com/",
            "http://localhost:5193/",
            "http://lume.localhost/thumb/x",
            "file:///C:/x.html",
            "http://tauri.localhost.example.com/",
            "data:text/html,x",
        ] {
            assert!(!trusted(bad, false), "{bad}");
        }
    }

    #[test]
    fn trusts_only_the_dev_server_in_development() {
        assert!(trusted("http://localhost:5193/", true));
        assert!(!trusted("http://localhost:5173/", true));
        assert!(!trusted("https://example.com/", true));
    }
}

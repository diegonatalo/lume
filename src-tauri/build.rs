use std::path::PathBuf;

/// Every command of the app. Declaring them here makes each one denied unless
/// a capability (capabilities/main.json) allows it for a window.
const COMMANDS: &[&str] = &[
    "events_subscribe",
    "window_zoom",
    "window_unsaved",
    "window_close_asked",
    "window_close",
    "presets_list",
    "presets_save",
    "presets_delete",
    "presets_import_cube",
    "presets_cube",
    "folder_pick",
    "folder_open",
    "folder_recent",
    "folder_forget",
    "folder_reveal",
    "folder_launch",
    "folder_cancel",
    "folder_close",
    "previews_usage",
    "previews_clear",
    "job_start",
    "job_cancel",
];

const LIBVIPS: &str = "../node_modules/@img/sharp-libvips-win32-x64/lib/libvips-42.dll";

fn main() {
    copy_libvips();
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("tauri build script failed");
}

/// The bundle puts the DLL next to the executable (tauri.conf.json). `cargo test` runs from other
/// folders, but puts in the PATH the folders a build script asks to link from.
fn copy_libvips() {
    println!("cargo:rerun-if-changed={LIBVIPS}");
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("cargo sets OUT_DIR"));
    std::fs::copy(LIBVIPS, out.join("libvips-42.dll"))
        .expect("libvips not found: run `pnpm install` first");
    println!("cargo:rustc-link-search=native={}", out.display());
}

//! The folder the app was asked to open (Explorer's "Abrir no Lume" or
//! `lume <pasta>`), from a command line.

use std::path::{Path, PathBuf};

use tauri::Url;

use crate::folders::normalize;
use crate::naming::is_input_image;

/// Explorer's menu on a drive runs `lume.exe "D:\"`, and Windows reads `\"` as a quote of the
/// argument: it arrives as `D:"`. No path has a quote.
fn with_last_separator(arg: &str) -> String {
    arg.strip_suffix('"').map_or_else(|| arg.to_owned(), |path| format!("{path}\\"))
}

/// Switches (`--...`) are ignored.
pub fn path_from_args(args: &[String], cwd: &Path) -> Option<PathBuf> {
    let candidate = args.iter().skip(1).find(|a| !a.is_empty() && !a.starts_with('-'))?;
    if candidate.to_lowercase().starts_with("file://") {
        return Url::parse(candidate).ok()?.to_file_path().ok().map(|p| normalize(&p));
    }
    Some(normalize(&cwd.join(with_last_separator(candidate))))
}

/// The folder to open for a launch path: the folder itself, or the folder of
/// a photo (so "Abrir com" on a photo works too). None for anything else.
pub fn folder_for_launch(path: &Path) -> Option<PathBuf> {
    if path.is_dir() {
        return Some(path.to_owned());
    }
    let photo = path.is_file() && is_input_image(&path.file_name()?.to_string_lossy());
    photo.then(|| path.parent().map(Path::to_owned)).flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn from(args: &[&str]) -> Option<PathBuf> {
        let args: Vec<_> = args.iter().map(|a| a.to_string()).collect();
        path_from_args(&args, Path::new(r"C:\trabalho"))
    }

    #[test]
    fn reads_the_first_argument_after_the_executable() {
        assert_eq!(from(&["lume.exe", r"D:\Fotos\praia"]), Some(r"D:\Fotos\praia".into()));
        assert_eq!(from(&["lume.exe", "fotos"]), Some(r"C:\trabalho\fotos".into()));
        assert_eq!(from(&["lume.exe"]), None);
    }

    #[test]
    fn opens_a_drive_from_the_menu_of_explorer() {
        assert_eq!(from(&["lume.exe", "D:\""]), Some(r"D:\".into()));
        assert_eq!(from(&["lume.exe", "\\\\servidor\\fotos\""]), Some(r"\\servidor\fotos\".into()));
        assert_eq!(from(&["lume.exe", r"D:\"]), Some(r"D:\".into()));
    }

    #[test]
    fn ignores_switches() {
        let args = ["lume.exe", "--remote-debugging-port=0", "-inspect", "", "fotos com espaço"];
        assert_eq!(from(&args), Some(r"C:\trabalho\fotos com espaço".into()));
        assert_eq!(from(&["lume.exe", "--original-process-start-time=1"]), None);
    }

    #[test]
    fn turns_a_file_url_into_a_path() {
        assert_eq!(
            from(&["lume.exe", "file:///C:/fotos%20de%20ver%C3%A3o"]),
            Some(r"C:\fotos de verão".into())
        );
        assert_eq!(
            from(&["lume.exe", "file://servidor/fotos/praia"]),
            Some(r"\\servidor\fotos\praia".into())
        );
    }

    #[test]
    fn opens_a_folder_or_the_folder_of_a_photo() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["foto.JPG", "notas.txt"] {
            std::fs::write(dir.path().join(name), "x").unwrap();
        }
        let open = |name: &str| folder_for_launch(&dir.path().join(name));
        assert_eq!(folder_for_launch(dir.path()).as_deref(), Some(dir.path()));
        assert_eq!(open("foto.JPG").as_deref(), Some(dir.path()));
        assert_eq!(open("notas.txt"), None);
        assert_eq!(open("nao-existe"), None);
    }
}

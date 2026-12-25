//! Folders the page may name. Only folders the person picked in the system
//! dialog or launched the app with (in this session or before, kept in the
//! recent list) are accepted.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::error::{AppError, AppResult};
use crate::settings::SettingsStore;

#[derive(Default)]
pub struct FolderAccess {
    /// By `folder_key`.
    picked: Mutex<HashSet<String>>,
}

/// Absolute, without `..` or a separator at the end.
pub fn normalize(path: &Path) -> PathBuf {
    std::path::absolute(path).unwrap_or_else(|_| path.to_owned()).components().collect()
}

/// The same for every spelling of a folder: Windows ignores case.
pub fn folder_key(path: &Path) -> String {
    normalize(path).to_string_lossy().to_lowercase()
}

impl FolderAccess {
    /// Records a folder the person just picked; returns it normalized.
    pub fn allow(&self, path: &Path) -> PathBuf {
        let folder = normalize(path);
        self.picked.lock().unwrap().insert(folder_key(&folder));
        folder
    }

    /// Fails unless `path` was picked by the person and still is a folder.
    pub fn authorize(&self, settings: &SettingsStore, path: &str) -> AppResult<PathBuf> {
        let folder = normalize(Path::new(path));
        let key = folder_key(&folder);
        let recent = || settings.recent().iter().any(|f| folder_key(Path::new(f)) == key);
        if !self.picked.lock().unwrap().contains(&key) && !recent() {
            let message = "Abra esta pasta pelo botão \"Escolher pasta\".";
            return Err(AppError::new("forbidden-folder", message));
        }
        if !folder.is_dir() {
            let message = "A pasta não existe mais ou não pode ser aberta.";
            return Err(AppError::new("folder-missing", message));
        }
        Ok(folder)
    }
}

/// The folder's own name; the whole path for a drive (`D:\`).
pub fn folder_name(path: &Path) -> String {
    path.file_name().unwrap_or(path.as_os_str()).to_string_lossy().into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, SettingsStore, FolderAccess) {
        let dir = tempfile::tempdir().unwrap();
        let settings = SettingsStore::open(&dir.path().join("profile"));
        (dir, settings, FolderAccess::default())
    }

    fn code(result: AppResult<PathBuf>) -> &'static str {
        result.unwrap_err().code
    }

    #[test]
    fn refuses_folders_the_person_never_picked() {
        let (dir, settings, access) = setup();
        let path = dir.path().to_str().unwrap();
        assert_eq!(code(access.authorize(&settings, path)), "forbidden-folder");
        access.allow(dir.path());
        let parent = dir.path().join("..");
        assert_eq!(code(access.authorize(&settings, parent.to_str().unwrap())), "forbidden-folder");
    }

    #[test]
    fn accepts_folders_picked_in_this_session_under_any_spelling() {
        let (dir, settings, access) = setup();
        access.allow(dir.path());
        for spelling in [dir.path().join("x").join(".."), dir.path().join("")] {
            let folder = access.authorize(&settings, spelling.to_str().unwrap()).unwrap();
            assert_eq!(folder, dir.path());
        }
        let shouted = dir.path().to_str().unwrap().to_uppercase();
        assert!(access.authorize(&settings, &shouted).is_ok());
    }

    #[test]
    fn accepts_folders_from_the_recent_list() {
        let (dir, settings, access) = setup();
        let path = dir.path().to_str().unwrap();
        settings.add_recent(path).unwrap();
        assert_eq!(access.authorize(&settings, path).unwrap(), dir.path());
    }

    #[test]
    fn reports_folders_that_no_longer_exist() {
        let (dir, settings, access) = setup();
        let gone = access.allow(&dir.path().join("gone"));
        assert_eq!(code(access.authorize(&settings, gone.to_str().unwrap())), "folder-missing");
    }

    #[test]
    fn names_a_folder_and_a_drive() {
        assert_eq!(folder_name(Path::new(r"C:\Fotos\praia")), "praia");
        assert_eq!(folder_name(Path::new(r"D:\")), r"D:\");
    }
}

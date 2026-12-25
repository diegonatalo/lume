//! App settings in `<data>/settings.json`, the same file of the Electron
//! version. Invalid or missing files fall back to defaults.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::files::write_atomic;
use crate::folders::folder_key;

const MAX_RECENT: usize = 8;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    recent_folders: Vec<String>,
}

fn remove(recent: &mut Vec<String>, folder: &str) {
    let key = folder_key(Path::new(folder));
    recent.retain(|f| folder_key(Path::new(f)) != key);
}

pub struct SettingsStore {
    file: PathBuf,
    current: Mutex<Settings>,
}

impl SettingsStore {
    pub fn open(data: &Path) -> Self {
        let file = data.join("settings.json");
        let text = fs::read_to_string(&file).unwrap_or_default();
        let mut settings: Settings = serde_json::from_str(&text).unwrap_or_default();
        settings.recent_folders.truncate(MAX_RECENT);
        Self { file, current: Mutex::new(settings) }
    }

    pub fn recent(&self) -> Vec<String> {
        self.current.lock().unwrap().recent_folders.clone()
    }

    fn change(&self, change: impl FnOnce(&mut Vec<String>)) -> io::Result<Vec<String>> {
        let mut current = self.current.lock().unwrap();
        change(&mut current.recent_folders);
        if let Some(dir) = self.file.parent() {
            fs::create_dir_all(dir)?;
        }
        let text = serde_json::to_string_pretty(&*current).expect("settings always serialize");
        write_atomic(&self.file, text.as_bytes())?;
        Ok(current.recent_folders.clone())
    }

    /// Moves `folder` to the top of the recent list.
    pub fn add_recent(&self, folder: &str) -> io::Result<Vec<String>> {
        self.change(|recent| {
            remove(recent, folder);
            recent.insert(0, folder.to_owned());
            recent.truncate(MAX_RECENT);
        })
    }

    pub fn remove_recent(&self, folder: &str) -> io::Result<Vec<String>> {
        self.change(|recent| remove(recent, folder))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_recent_folders_newest_first_without_repeats() {
        let dir = tempfile::tempdir().unwrap();
        // The profile folder is made on the first change.
        let data = dir.path().join("profile");
        let store = SettingsStore::open(&data);
        assert!(store.recent().is_empty());
        store.add_recent("/a").unwrap();
        store.add_recent("/b").unwrap();
        assert_eq!(store.add_recent("/a").unwrap(), ["/a", "/b"]);
        // Exactly what the Electron version wrote.
        assert_eq!(
            fs::read_to_string(data.join("settings.json")).unwrap(),
            "{\n  \"recentFolders\": [\n    \"/a\",\n    \"/b\"\n  ]\n}"
        );
        assert_eq!(SettingsStore::open(&data).recent(), ["/a", "/b"]);
        assert_eq!(store.remove_recent("/a").unwrap(), ["/b"]);
    }

    #[test]
    fn counts_two_spellings_of_a_folder_as_one() {
        let dir = tempfile::tempdir().unwrap();
        // Both, as an earlier version could write them.
        let text = r#"{"recentFolders":["C:\\Fotos","C:\\outra","c:\\fotos"]}"#;
        fs::write(dir.path().join("settings.json"), text).unwrap();
        let store = SettingsStore::open(dir.path());
        assert_eq!(store.recent().len(), 3);
        assert_eq!(store.add_recent(r"C:\FOTOS").unwrap(), [r"C:\FOTOS", r"C:\outra"]);
        assert_eq!(store.remove_recent(r"C:\fotos").unwrap(), [r"C:\outra"]);
    }

    #[test]
    fn keeps_at_most_8_folders() {
        let dir = tempfile::tempdir().unwrap();
        let store = SettingsStore::open(dir.path());
        for i in 0..10 {
            store.add_recent(&format!("/f{i}")).unwrap();
        }
        assert_eq!(store.recent().len(), 8);
        assert_eq!(store.recent()[0], "/f9");
    }

    #[test]
    fn falls_back_to_defaults_on_a_corrupt_file() {
        let dir = tempfile::tempdir().unwrap();
        for text in ["{ not json", r#"{"recentFolders":"x"}"#] {
            fs::write(dir.path().join("settings.json"), text).unwrap();
            assert!(SettingsStore::open(dir.path()).recent().is_empty());
        }
    }
}

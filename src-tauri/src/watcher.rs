//! Watches the open folder for photos added, removed or replaced. Changes to
//! other files (the app's `.tmp` files, the manifest, subfolders) are ignored.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::thread;
use std::time::Duration;

use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};

use crate::naming::is_input_image;

/// Watches until dropped.
pub struct FolderWatcher {
    folder: PathBuf,
    _watcher: RecommendedWatcher,
}

/// An event without a path counts: it may hide a photo (too many changes at once).
fn concerns_photos(event: &Event) -> bool {
    let is_photo =
        |p: &PathBuf| p.file_name().is_some_and(|n| is_input_image(&n.to_string_lossy()));
    event.paths.is_empty() || event.paths.iter().any(is_photo)
}

impl FolderWatcher {
    /// `on_change` runs once per burst of changes, after `quiet` without new ones. It never runs
    /// after the watcher is dropped, unless it had already started.
    pub fn start(
        folder: &Path,
        quiet: Duration,
        on_change: impl Fn() + Send + 'static,
    ) -> notify::Result<Self> {
        let (changed, changes) = channel();
        let mut watcher =
            notify::recommended_watcher(move |event: notify::Result<Event>| match event {
                Ok(event) if concerns_photos(&event) => {
                    let _ = changed.send(());
                }
                Ok(_) => {}
                Err(e) => eprintln!("[watch] {e}"),
            })?;
        watcher.watch(folder, RecursiveMode::NonRecursive)?;
        thread::spawn(move || {
            while changes.recv().is_ok() {
                loop {
                    match changes.recv_timeout(quiet) {
                        Ok(()) => {}
                        Err(RecvTimeoutError::Timeout) => break on_change(),
                        Err(RecvTimeoutError::Disconnected) => return,
                    }
                }
            }
        });
        Ok(Self { folder: folder.to_owned(), _watcher: watcher })
    }

    pub fn folder(&self) -> &Path {
        &self.folder
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::mpsc::Receiver;

    use super::*;

    const QUIET: Duration = Duration::from_millis(150);
    const LONG: Duration = Duration::from_secs(10);
    const NOTHING: Duration = Duration::from_millis(600);

    fn watch(folder: &Path) -> (FolderWatcher, Receiver<()>) {
        let (tx, rx) = channel();
        let on_change = move || {
            let _ = tx.send(());
        };
        (FolderWatcher::start(folder, QUIET, on_change).unwrap(), rx)
    }

    #[test]
    fn reports_one_change_per_burst_and_the_next_one_too() {
        let dir = tempfile::tempdir().unwrap();
        let (_watcher, changes) = watch(dir.path());
        for name in ["a.jpg", "b.PNG", "c.webp"] {
            fs::write(dir.path().join(name), "x").unwrap();
        }
        changes.recv_timeout(LONG).unwrap();
        assert!(changes.recv_timeout(NOTHING).is_err());
        fs::remove_file(dir.path().join("a.jpg")).unwrap();
        changes.recv_timeout(LONG).unwrap();
    }

    #[test]
    fn ignores_the_apps_own_files_and_other_files() {
        let dir = tempfile::tempdir().unwrap();
        let (_watcher, changes) = watch(dir.path());
        for name in ["a.jpg.tmp", ".lume.json", "notes.txt", "x.heic"] {
            fs::write(dir.path().join(name), "x").unwrap();
        }
        let output = dir.path().join("dark-aesthetic");
        fs::create_dir(&output).unwrap();
        fs::write(output.join("a.jpg"), "x").unwrap();
        assert!(changes.recv_timeout(NOTHING).is_err());
    }

    #[test]
    fn drops_pending_changes_when_it_stops() {
        let dir = tempfile::tempdir().unwrap();
        let (watcher, changes) = watch(dir.path());
        assert_eq!(watcher.folder(), dir.path());
        fs::write(dir.path().join("a.jpg"), "x").unwrap();
        drop(watcher);
        fs::write(dir.path().join("b.jpg"), "x").unwrap();
        assert!(changes.recv_timeout(NOTHING).is_err());
    }

    #[test]
    fn counts_an_event_without_a_path() {
        assert!(concerns_photos(&Event::default()));
        assert!(!concerns_photos(&Event::default().add_path("notes.txt".into())));
        assert!(concerns_photos(&Event::default().add_path("a.JPG".into())));
    }

    #[test]
    fn reports_a_folder_it_cannot_watch() {
        let gone = Path::new("lume-does-not-exist");
        assert!(FolderWatcher::start(gone, QUIET, || {}).is_err());
    }
}

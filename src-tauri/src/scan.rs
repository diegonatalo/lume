//! Lists the photos at the top level of a folder: subfolders (such as the ones
//! the app creates) and `.tmp` leftovers are left out. Photos that are only in
//! the cloud are named and never opened: reading one downloads it.

use std::collections::HashMap;
use std::io;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::thread;
use std::time::{Duration, SystemTime};

use serde::Serialize;

use crate::files::hash_file;
use crate::images::{Facts, facts};
use crate::naming::is_input_image;

/// Reading is as slow as the disk: more threads than this do not help.
const MAX_THREADS: usize = 8;

/// Time between two reports of the progress. A folder read before the first one has none.
const PROGRESS_EVERY: Duration = Duration::from_millis(200);

/// Whether the content is not in this computer (OneDrive and others). Looking does not download it.
fn is_cloud_only(attributes: u32) -> bool {
    const OFFLINE: u32 = 0x1000;
    const RECALL_ON_OPEN: u32 = 0x4_0000;
    const RECALL_ON_DATA_ACCESS: u32 = 0x40_0000;
    attributes & (OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS) != 0
}

/// One core is left for the interface.
pub fn worker_count() -> usize {
    thread::available_parallelism().map_or(1, |n| n.get().saturating_sub(1).max(1))
}

/// `ScannedPhoto` in `src/shared/gallery.ts`, where the page sorts and groups them.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedPhoto {
    pub name: String,
    pub size: u64,
    /// SHA-256 of the file.
    pub hash: String,
    /// The Lume mark in the metadata, if the app made this file.
    pub lume_mark: Option<String>,
    pub dhash: Option<String>,
    /// Width times height; 0 if the image could not be read.
    #[serde(skip)]
    pub pixels: u64,
}

/// What a folder holds.
#[derive(Debug)]
pub struct Scan {
    /// Sorted by name, byte by byte: the natural order is up to the page.
    pub photos: Vec<ScannedPhoto>,
    /// Photos that are there but could not be opened: locked by another program or forbidden.
    pub unreadable: Vec<String>,
    /// Photos whose content is only in the cloud.
    pub cloud_only: Vec<String>,
}

#[derive(Clone)]
struct Known {
    size: u64,
    modified: SystemTime,
    hash: String,
    facts: Facts,
}

/// Remembers each file by path, size and modification time.
#[derive(Default)]
pub struct Scanner {
    known: Mutex<HashMap<PathBuf, Known>>,
}

impl Scanner {
    pub fn scan(&self, folder: &Path) -> io::Result<Scan> {
        let scan = self.scan_until(folder, &AtomicBool::new(false), |_, _| {})?;
        Ok(scan.expect("nobody cancels it"))
    }

    /// Tells how many photos were read, and of how many, from time to time. None if canceled:
    /// what was read by then is remembered.
    pub fn scan_until(
        &self,
        folder: &Path,
        canceled: &AtomicBool,
        on_progress: impl Fn(usize, usize),
    ) -> io::Result<Option<Scan>> {
        let (mut names, mut cloud_only) = (vec![], vec![]);
        for entry in std::fs::read_dir(folder)?.flatten() {
            let Ok(name) = entry.file_name().into_string() else { continue };
            if !is_input_image(&name) || !entry.file_type().is_ok_and(|t| t.is_file()) {
                continue;
            }
            // From the listing: the file is not opened.
            let cloud = entry.metadata().is_ok_and(|info| is_cloud_only(info.file_attributes()));
            if cloud { cloud_only.push(name) } else { names.push(name) }
        }
        names.sort();
        cloud_only.sort();

        let (next, done) = (AtomicUsize::new(0), AtomicUsize::new(0));
        let read = || {
            let mut photos = vec![];
            while !canceled.load(Ordering::Relaxed)
                && let Some(name) = names.get(next.fetch_add(1, Ordering::Relaxed))
            {
                match self.read(folder, name) {
                    Ok(photo) => photos.push(Ok(photo)),
                    // Removed while scanning.
                    Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                    Err(_) => photos.push(Err(name.clone())),
                }
                done.fetch_add(1, Ordering::Relaxed);
            }
            photos
        };
        let threads = worker_count().min(MAX_THREADS).min(names.len());
        let (mut photos, mut unreadable) = (vec![], vec![]);
        thread::scope(|scope| {
            // Nothing is sent: it closes when the last thread ends.
            let (working, ended) = channel::<()>();
            let start = |working| {
                scope.spawn(move || {
                    let _working = working;
                    read()
                })
            };
            let running: Vec<_> = (0..threads).map(|_| start(working.clone())).collect();
            drop(working);
            while ended.recv_timeout(PROGRESS_EVERY) == Err(RecvTimeoutError::Timeout) {
                on_progress(done.load(Ordering::Relaxed), names.len());
            }
            for read in running.into_iter().flat_map(|t| t.join().expect("the scan does not panic"))
            {
                match read {
                    Ok(photo) => photos.push(photo),
                    Err(name) => unreadable.push(name),
                }
            }
        });
        if canceled.load(Ordering::Relaxed) {
            return Ok(None);
        }
        photos.sort_by(|a: &ScannedPhoto, b| a.name.cmp(&b.name));
        unreadable.sort();
        Ok(Some(Scan { photos, unreadable, cloud_only }))
    }

    /// No photo is read while the result lives.
    #[cfg(test)]
    pub fn stall(&self) -> impl Drop + '_ {
        self.known.lock().unwrap()
    }

    fn read(&self, folder: &Path, name: &str) -> io::Result<ScannedPhoto> {
        let path = folder.join(name);
        let info = path.metadata()?;
        let (size, modified) = (info.len(), info.modified()?);
        let known = self.known.lock().unwrap().get(&path).cloned();
        let known = match known.filter(|k| k.size == size && k.modified == modified) {
            Some(known) => known,
            None => {
                let known = Known { size, modified, hash: hash_file(&path)?, facts: facts(&path) };
                self.known.lock().unwrap().insert(path, known.clone());
                known
            }
        };
        let Known { hash, facts: Facts { lume_mark, dhash, pixels }, .. } = known;
        Ok(ScannedPhoto { name: name.to_owned(), size, hash, lume_mark, dhash, pixels })
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::color::Compiled;
    use crate::files::test_support::{lock, set_cloud_only, source};
    use crate::images::edit;
    use crate::presets::built_in;

    #[test]
    fn lists_only_top_level_images_with_hashes_and_marks() {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| dir.path().join(name);
        fs::copy(source("gradient.png"), at("foto-10.png")).unwrap();
        fs::copy(source("gradient.png"), at("foto-2.png")).unwrap();
        fs::copy(source("tones.webp"), at("Praia.webp")).unwrap();
        let dark = Compiled::new(&built_in()[0], None);
        fs::write(at("edited.jpg"), &*edit(&source("scene.jpg"), &dark).unwrap()).unwrap();
        for name in ["notes.txt", "half.jpg.tmp", "phone.heic", "broken.jpg"] {
            fs::write(at(name), "x").unwrap();
        }
        fs::create_dir(at("dark-aesthetic")).unwrap();
        fs::copy(source("scene.jpg"), at("dark-aesthetic").join("inside.jpg")).unwrap();

        let Scan { photos, unreadable, cloud_only } = Scanner::default().scan(dir.path()).unwrap();
        assert!(unreadable.is_empty() && cloud_only.is_empty());
        let names: Vec<_> = photos.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, ["Praia.webp", "broken.jpg", "edited.jpg", "foto-10.png", "foto-2.png"]);
        let [praia, broken, edited, ten, two] = &photos[..] else { unreachable!() };
        assert_eq!(ten.hash, two.hash);
        assert_eq!(ten.size, fs::metadata(source("gradient.png")).unwrap().len());
        assert_eq!(edited.lume_mark.as_deref(), Some("lume:dark-aesthetic@v1"));
        assert_eq!((&praia.lume_mark, &broken.dhash), (&None, &None));
        assert!(praia.dhash.is_some());
        let json = serde_json::to_value(praia).unwrap();
        assert!(json["lumeMark"].is_null() && json["dhash"].is_string());
    }

    #[test]
    fn notices_when_a_file_changes() {
        let dir = tempfile::tempdir().unwrap();
        let scanner = Scanner::default();
        let hash = |name: &str| {
            fs::copy(source(name), dir.path().join("a.png")).unwrap();
            scanner.scan(dir.path()).unwrap().photos.remove(0).hash
        };
        assert_ne!(hash("gradient.png"), hash("noise.png"));
    }

    #[test]
    fn names_the_photos_it_cannot_open() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["a.png", "b.png"] {
            fs::copy(source("gradient.png"), dir.path().join(name)).unwrap();
        }
        let locked = lock(&dir.path().join("b.png"));
        let scanner = Scanner::default();
        let scan = scanner.scan(dir.path()).unwrap();
        assert_eq!((scan.photos.len(), scan.unreadable), (1, vec!["b.png".to_owned()]));
        drop(locked);
        assert_eq!(scanner.scan(dir.path()).unwrap().photos.len(), 2);
    }

    #[test]
    fn names_the_photos_that_are_only_in_the_cloud_without_opening_them() {
        // As OneDrive marks a file it has not downloaded, one it has, and one to keep here.
        assert!(is_cloud_only(0x50_1620));
        assert!(!is_cloud_only(0x20));
        assert!(!is_cloud_only(0x8_0020));

        let dir = tempfile::tempdir().unwrap();
        for name in ["a.png", "b.png"] {
            fs::copy(source("gradient.png"), dir.path().join(name)).unwrap();
        }
        let scanner = Scanner::default();
        assert_eq!(scanner.scan(dir.path()).unwrap().photos.len(), 2);
        // Also one it already knew. Opening it would fail, and make it unreadable.
        set_cloud_only(&dir.path().join("b.png"), true);
        let locked = lock(&dir.path().join("b.png"));
        let scan = scanner.scan(dir.path()).unwrap();
        assert_eq!((scan.photos.len(), scan.unreadable), (1, vec![]));
        assert_eq!(scan.cloud_only, ["b.png"]);
        drop(locked);
        set_cloud_only(&dir.path().join("b.png"), false);
        assert_eq!(scanner.scan(dir.path()).unwrap().photos.len(), 2);
    }

    #[test]
    fn tells_the_progress_of_a_slow_folder_and_stops_when_canceled() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..20 {
            fs::copy(source("gradient.png"), dir.path().join(format!("{i}.png"))).unwrap();
        }
        let scanner = Scanner::default();
        let canceled = AtomicBool::new(false);
        let stalled = std::cell::Cell::new(Some(scanner.stall()));
        let scan = scanner.scan_until(dir.path(), &canceled, |done, total| {
            assert_eq!((done, total), (0, 20));
            canceled.store(true, Ordering::Relaxed);
            drop(stalled.take());
        });
        assert!(scan.unwrap().is_none());
        // Each thread ends the photo it had started, and no other.
        assert!(scanner.known.lock().unwrap().len() <= MAX_THREADS);
        assert_eq!(scanner.scan(dir.path()).unwrap().photos.len(), 20);
    }

    #[test]
    fn reports_a_folder_that_cannot_be_read() {
        assert!(Scanner::default().scan(Path::new("does-not-exist")).is_err());
    }
}

//! Lists the photos at the top level of a folder: subfolders (such as the ones
//! the app creates) and `.tmp` leftovers are left out.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::SystemTime;

use serde::Serialize;

use crate::files::hash_file;
use crate::images::{Facts, facts};
use crate::naming::is_input_image;

/// Reading is as slow as the disk: more threads than this do not help.
const MAX_THREADS: usize = 8;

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
        let mut names: Vec<String> = std::fs::read_dir(folder)?
            .flatten()
            .filter(|entry| entry.file_type().is_ok_and(|t| t.is_file()))
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter(|name| is_input_image(name))
            .collect();
        names.sort();

        let next = AtomicUsize::new(0);
        let read = || {
            let mut photos = vec![];
            while let Some(name) = names.get(next.fetch_add(1, Ordering::Relaxed)) {
                match self.read(folder, name) {
                    Ok(photo) => photos.push(Ok(photo)),
                    // Removed while scanning.
                    Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                    Err(_) => photos.push(Err(name.clone())),
                }
            }
            photos
        };
        let threads = worker_count().min(MAX_THREADS).min(names.len());
        let (mut photos, mut unreadable) = (vec![], vec![]);
        thread::scope(|scope| {
            let running: Vec<_> = (0..threads).map(|_| scope.spawn(read)).collect();
            for read in running.into_iter().flat_map(|t| t.join().expect("the scan does not panic"))
            {
                match read {
                    Ok(photo) => photos.push(photo),
                    Err(name) => unreadable.push(name),
                }
            }
        });
        photos.sort_by(|a: &ScannedPhoto, b| a.name.cmp(&b.name));
        unreadable.sort();
        Ok(Scan { photos, unreadable })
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
    use crate::files::test_support::{lock, source};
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

        let Scan { photos, unreadable } = Scanner::default().scan(dir.path()).unwrap();
        assert!(unreadable.is_empty());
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
    fn reports_a_folder_that_cannot_be_read() {
        assert!(Scanner::default().scan(Path::new("does-not-exist")).is_err());
    }
}

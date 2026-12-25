//! Thumbnails and before/after previews, cached in `<data>/cache` under the
//! hash of the photo's bytes (and of the preset's parameters, for "after"), so
//! a renamed or moved photo reuses them and an edited one never shows a stale
//! image. The cache has a size limit: past it, the oldest images go.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex};
use std::time::SystemTime;

use crate::color::Compiled;
use crate::files::{hash_file, is_sha256, write_atomic};
use crate::images::{preview, thumbnail};
use crate::naming::TMP_SUFFIX;
use crate::presets::Preset;
use crate::vips::{Bytes, ImageError};

/// Room for the thumbnails of thousands of photos and hundreds of comparisons.
const CACHE_LIMIT: u64 = 500 * 1000 * 1000;

/// An image the page asks for. Photos are addressed by content hash, never by
/// path: the page cannot ask for files the person did not open.
#[derive(Debug, PartialEq)]
pub enum ImageRequest {
    Thumb { hash: String },
    Before { hash: String },
    After { hash: String, preset: String },
}

impl ImageRequest {
    /// `/thumb/<hash>`, `/before/<hash>` and `/after/<hash>/<preset>`.
    pub fn parse(path: &str) -> Option<Self> {
        let mut parts = path.strip_prefix('/')?.split('/');
        let (kind, hash) = (parts.next()?, parts.next()?.to_owned());
        let request = match (kind, parts.next()) {
            ("thumb", None) => Self::Thumb { hash },
            ("before", None) => Self::Before { hash },
            ("after", Some(preset)) => Self::After { hash, preset: preset.to_owned() },
            _ => return None,
        };
        (parts.next().is_none() && is_sha256(request.hash())).then_some(request)
    }

    pub fn hash(&self) -> &str {
        match self {
            Self::Thumb { hash } | Self::Before { hash } | Self::After { hash, .. } => hash,
        }
    }
}

pub struct Previews {
    dir: PathBuf,
    /// In bytes.
    limit: u64,
    /// Bytes in the cache. None until it is measured.
    used: Mutex<Option<u64>>,
    /// Files being made now: whoever asks for the same one waits for it.
    making: Mutex<HashSet<String>>,
    made: Condvar,
}

/// Frees the name when the work ends, whatever happened.
struct Turn<'a>(&'a Previews, String);

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        self.0.making.lock().unwrap().remove(&self.1);
        self.0.made.notify_all();
    }
}

/// Only what this module writes: `<hash>-<kind>.jpg`, or what is left of its `.tmp`.
fn is_preview(name: &str) -> bool {
    let name = name.strip_suffix(TMP_SUFFIX).unwrap_or(name);
    name.ends_with(".jpg")
        && name
            .split_at_checked(64)
            .is_some_and(|(hash, kind)| is_sha256(hash) && kind.starts_with('-'))
}

struct Preview {
    path: PathBuf,
    size: u64,
    made: SystemTime,
}

impl Previews {
    pub fn new(dir: PathBuf) -> Self {
        Self::with_limit(dir, CACHE_LIMIT)
    }

    fn with_limit(dir: PathBuf, limit: u64) -> Self {
        let (used, making) = (Mutex::default(), Mutex::default());
        Self { dir, limit, used, making, made: Condvar::new() }
    }

    fn list(&self) -> io::Result<Vec<Preview>> {
        let files = match fs::read_dir(&self.dir) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(vec![]),
            files => files?,
        };
        let files = files.flatten().filter(|f| is_preview(&f.file_name().to_string_lossy()));
        let previews = files.filter_map(|file| {
            let info = file.metadata().ok().filter(|info| info.is_file())?;
            Some(Preview { path: file.path(), size: info.len(), made: info.modified().ok()? })
        });
        Ok(previews.collect())
    }

    /// Removes the oldest images until what is left fits in `target`. Gives the bytes left: an
    /// image in use stays.
    fn shrink(&self, target: u64) -> io::Result<u64> {
        let mut previews = self.list()?;
        previews.sort_by_key(|p| p.made);
        let mut left = previews.iter().map(|p| p.size).sum();
        for preview in previews {
            if left <= target {
                break;
            }
            match fs::remove_file(&preview.path) {
                Ok(()) => left -= preview.size,
                Err(e) => eprintln!("[previews] cannot remove: {e}"),
            }
        }
        Ok(left)
    }

    /// Bytes on disk. A cache from before the limit is brought down to it here.
    pub fn usage(&self) -> io::Result<u64> {
        let mut used = self.used.lock().unwrap();
        let left = self.shrink(self.limit)?;
        *used = Some(left);
        Ok(left)
    }

    /// Removes every image; they are made again when they are needed. Gives the bytes left.
    pub fn clear(&self) -> io::Result<u64> {
        let mut used = self.used.lock().unwrap();
        let left = self.shrink(0)?;
        *used = Some(left);
        Ok(left)
    }

    /// Counts an image just written and keeps the cache within the limit.
    fn count(&self, size: u64) {
        let mut used = self.used.lock().unwrap();
        let total = used.map(|used| used + size);
        if total.is_some_and(|total| total <= self.limit) {
            *used = total;
            return;
        }
        // Past the limit, to a bit less than it: or every image from now on would read the folder.
        let target = if total.is_some() { self.limit / 10 * 9 } else { self.limit };
        match self.shrink(target) {
            Ok(left) => *used = Some(left),
            Err(e) => eprintln!("[previews] cannot measure the cache: {e}"),
        }
    }

    /// The image `<hash>-<kind>.jpg`, made from the photo only if it is not there yet.
    fn cached(
        &self,
        hash: &str,
        kind: &str,
        photo: &Path,
        make: impl FnOnce() -> Result<Bytes, ImageError>,
    ) -> Result<Vec<u8>, ImageError> {
        let name = format!("{hash}-{kind}.jpg");
        let file = self.dir.join(&name);
        let mut making =
            self.made.wait_while(self.making.lock().unwrap(), |m| m.contains(&name)).unwrap();
        making.insert(name.clone());
        drop(making);
        let _turn = Turn(self, name);

        if let Ok(data) = fs::read(&file) {
            return Ok(data);
        }
        let data = make()?;
        // Replaced since the folder was read: this is the image of another photo, and here (or
        // in the page, which keeps it too) it would pass for this one from now on.
        if !hash_file(photo).is_ok_and(|now| now == hash) {
            return Err(ImageError::Failed("the photo changed on disk".into()));
        }
        let saved = fs::create_dir_all(&self.dir).and_then(|()| write_atomic(&file, &data));
        match saved {
            Ok(()) => self.count(data.len() as u64),
            // The image still shows; it is made again the next time.
            Err(e) => eprintln!("[previews] cache write failed: {e}"),
        }
        Ok(data.to_vec())
    }

    pub fn thumb(&self, hash: &str, photo: &Path) -> Result<Vec<u8>, ImageError> {
        self.cached(hash, "thumb", photo, || thumbnail(photo))
    }

    pub fn before(&self, hash: &str, photo: &Path) -> Result<Vec<u8>, ImageError> {
        self.cached(hash, "before", photo, || preview(photo, None))
    }

    pub fn after(
        &self,
        hash: &str,
        photo: &Path,
        preset: &Preset,
        compiled: &Compiled,
    ) -> Result<Vec<u8>, ImageError> {
        let kind = format!("{}-{}", preset.id, &preset.params_hash()[..16]);
        self.cached(hash, &kind, photo, || preview(photo, Some(compiled)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::test_support::{names, source};
    use crate::presets::built_in;

    #[test]
    fn reads_thumbnail_before_and_after_addresses() {
        let hash = "a".repeat(64);
        let parse = |path: String| ImageRequest::parse(&path);
        assert_eq!(
            parse(format!("/thumb/{hash}")),
            Some(ImageRequest::Thumb { hash: hash.clone() })
        );
        assert_eq!(
            parse(format!("/before/{hash}")),
            Some(ImageRequest::Before { hash: hash.clone() })
        );
        let preset = "dark-aesthetic".to_owned();
        assert_eq!(
            parse(format!("/after/{hash}/dark-aesthetic")),
            Some(ImageRequest::After { hash: hash.clone(), preset })
        );
        for bad in [
            "/C:/Windows/win.ini".into(),
            format!("/thumb/{hash}/extra"),
            "/thumb/../../secret".into(),
            format!("/other/{hash}"),
            "/thumb/ABC".into(),
            format!("/after/{hash}"),
            format!("/after/{hash}/x/y"),
            format!("thumb/{hash}"),
            String::new(),
        ] {
            assert_eq!(parse(bad.clone()), None, "{bad}");
        }
    }

    #[test]
    fn keeps_each_image_under_the_hash_of_the_photo_and_of_the_parameters() {
        let dir = tempfile::tempdir().unwrap();
        let previews = Previews::new(dir.path().join("cache"));
        let photo = source("scene.jpg");
        let hash = hash_file(&photo).unwrap();
        let first = previews.thumb(&hash, &photo).unwrap();
        previews.before(&hash, &photo).unwrap();
        let dark = &built_in()[0];
        previews.after(&hash, &photo, dark, &Compiled::new(dark, None)).unwrap();
        // The names of the Electron version: its cache keeps being used.
        assert_eq!(
            names(&dir.path().join("cache")),
            [
                format!("{hash}-before.jpg"),
                format!("{hash}-dark-aesthetic-ffc6ae1041290185.jpg"),
                format!("{hash}-thumb.jpg")
            ]
        );
        // From the cache: the photo is not even read.
        assert_eq!(previews.thumb(&hash, Path::new("gone.jpg")).unwrap(), first);
    }

    #[test]
    fn makes_an_image_asked_for_twice_at_once_only_once() {
        let dir = tempfile::tempdir().unwrap();
        let previews = Previews::new(dir.path().to_owned());
        let photo = source("noise.png");
        let hash = hash_file(&photo).unwrap();
        let made = std::sync::atomic::AtomicU32::new(0);
        std::thread::scope(|s| {
            for _ in 0..8 {
                s.spawn(|| {
                    previews.cached(&hash, "thumb", &photo, || {
                        made.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        thumbnail(&photo)
                    })
                });
            }
        });
        assert_eq!(made.into_inner(), 1);
    }

    /// A cache with room for 100 bytes, and files of 30 bytes from the oldest to the newest.
    fn full(dir: &Path, names: &[String]) -> Previews {
        for (age, name) in names.iter().rev().enumerate() {
            let file = fs::File::create(dir.join(name)).unwrap();
            file.set_len(30).unwrap();
            let made = SystemTime::now() - std::time::Duration::from_secs(60 * (age as u64 + 1));
            file.set_modified(made).unwrap();
        }
        Previews::with_limit(dir.to_owned(), 100)
    }

    fn named(letter: char) -> String {
        format!("{}-thumb.jpg", letter.to_string().repeat(64))
    }

    #[test]
    fn removes_the_oldest_images_past_the_limit_and_nothing_else() {
        let dir = tempfile::tempdir().unwrap();
        // The Electron version kept other files in this folder.
        let others = ["settings.json", "foto.jpg", "data_0"];
        for name in others {
            fs::write(dir.path().join(name), vec![0; 500]).unwrap();
        }
        // The names are not in the order of the dates.
        let previews = full(dir.path(), &['d', 'a', 'c', 'b'].map(named));
        assert_eq!(previews.usage().unwrap(), 90);
        let mut left = others.map(String::from).to_vec();
        left.extend(['a', 'b', 'c'].map(named));
        left.sort();
        assert_eq!(names(dir.path()), left);
    }

    #[test]
    fn stays_within_the_limit_as_images_are_made() {
        let dir = tempfile::tempdir().unwrap();
        let photo = source("noise.png");
        let hash = hash_file(&photo).unwrap();
        let size = thumbnail(&photo).unwrap().len() as u64;
        let previews = Previews::with_limit(dir.path().to_owned(), size * 3);
        for n in 0..10 {
            previews.cached(&hash, &format!("p{n}"), &photo, || thumbnail(&photo)).unwrap();
            assert!(previews.list().unwrap().len() <= 3);
        }
        // The one just made is there.
        assert!(names(dir.path()).contains(&format!("{hash}-p9.jpg")));
    }

    #[test]
    fn clears_the_images_and_makes_them_again() {
        let dir = tempfile::tempdir().unwrap();
        let profile = dir.path().join("cache");
        assert_eq!(Previews::new(profile.clone()).usage().unwrap(), 0);
        fs::create_dir(&profile).unwrap();
        full(&profile, &[named('a'), format!("{}.tmp", named('b'))]);
        let previews = Previews::new(profile.clone());
        fs::write(profile.join("mine.jpg"), "x").unwrap();
        let photo = source("noise.png");
        let hash = hash_file(&photo).unwrap();
        let thumb = previews.thumb(&hash, &photo).unwrap();
        assert_eq!(previews.clear().unwrap(), 0);
        assert_eq!(names(&profile), ["mine.jpg"]);
        assert_eq!(previews.thumb(&hash, &photo).unwrap(), thumb);
        assert_eq!(names(&profile).len(), 2);
    }

    #[test]
    fn a_photo_that_cannot_be_read_does_not_block_the_next_try() {
        let dir = tempfile::tempdir().unwrap();
        let previews = Previews::new(dir.path().to_owned());
        let photo = source("noise.png");
        let hash = hash_file(&photo).unwrap();
        assert!(previews.thumb(&hash, Path::new("gone.jpg")).is_err());
        assert!(previews.thumb(&hash, &photo).is_ok());
    }

    #[test]
    fn never_keeps_the_image_of_a_photo_that_took_the_place_of_another() {
        let dir = tempfile::tempdir().unwrap();
        let previews = Previews::new(dir.path().join("cache"));
        let photo = dir.path().join("a.png");
        std::fs::copy(source("noise.png"), &photo).unwrap();
        let hash = hash_file(&photo).unwrap();
        // Replaced after the folder was read, and then while the image was made.
        std::fs::copy(source("gradient.png"), &photo).unwrap();
        assert!(previews.thumb(&hash, &photo).is_err());
        std::fs::copy(source("noise.png"), &photo).unwrap();
        let replaced = previews.cached(&hash, "thumb", &photo, || {
            std::fs::copy(source("gradient.png"), &photo).unwrap();
            thumbnail(&photo)
        });
        assert!(replaced.is_err());
        std::fs::copy(source("noise.png"), &photo).unwrap();
        let right = thumbnail(&photo).unwrap().to_vec();
        assert_eq!(previews.thumb(&hash, &photo).unwrap(), right);
    }
}

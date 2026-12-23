//! Thumbnails and before/after previews, cached in `<data>/cache` under the
//! hash of the photo's bytes (and of the preset's parameters, for "after"), so
//! a renamed or moved photo reuses them and an edited one never shows a stale
//! image.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex};

use crate::color::Compiled;
use crate::files::{is_sha256, write_atomic};
use crate::images::{preview, thumbnail};
use crate::presets::Preset;
use crate::vips::{Bytes, ImageError};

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

impl Previews {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir, making: Mutex::default(), made: Condvar::new() }
    }

    fn cached(
        &self,
        name: String,
        make: impl FnOnce() -> Result<Bytes, ImageError>,
    ) -> Result<Vec<u8>, ImageError> {
        let file = self.dir.join(&name);
        let mut making =
            self.made.wait_while(self.making.lock().unwrap(), |m| m.contains(&name)).unwrap();
        making.insert(name.clone());
        drop(making);
        let _turn = Turn(self, name);

        if let Ok(data) = std::fs::read(&file) {
            return Ok(data);
        }
        let data = make()?;
        let saved = std::fs::create_dir_all(&self.dir).and_then(|()| write_atomic(&file, &data));
        if let Err(e) = saved {
            // The image still shows; it is made again the next time.
            eprintln!("[previews] cache write failed: {e}");
        }
        Ok(data.to_vec())
    }

    pub fn thumb(&self, hash: &str, photo: &Path) -> Result<Vec<u8>, ImageError> {
        self.cached(format!("{hash}-thumb.jpg"), || thumbnail(photo))
    }

    pub fn before(&self, hash: &str, photo: &Path) -> Result<Vec<u8>, ImageError> {
        self.cached(format!("{hash}-before.jpg"), || preview(photo, None))
    }

    pub fn after(
        &self,
        hash: &str,
        photo: &Path,
        preset: &Preset,
        compiled: &Compiled,
    ) -> Result<Vec<u8>, ImageError> {
        let params = &preset.params_hash()[..16];
        self.cached(format!("{hash}-{}-{params}.jpg", preset.id), || preview(photo, Some(compiled)))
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
        let hash = "a".repeat(64);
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
        let made = std::sync::atomic::AtomicU32::new(0);
        std::thread::scope(|s| {
            for _ in 0..8 {
                s.spawn(|| {
                    previews.cached("x.jpg".into(), || {
                        made.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        thumbnail(&source("noise.png"))
                    })
                });
            }
        });
        assert_eq!(made.into_inner(), 1);
    }

    #[test]
    fn a_photo_that_cannot_be_read_does_not_block_the_next_try() {
        let dir = tempfile::tempdir().unwrap();
        let previews = Previews::new(dir.path().to_owned());
        assert!(previews.thumb("x", Path::new("gone.jpg")).is_err());
        assert!(previews.thumb("x", &source("noise.png")).is_ok());
    }
}

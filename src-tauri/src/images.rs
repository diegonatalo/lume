//! Reads and writes photos: the full edit, the previews, and what a scan
//! needs to know about each file.

use std::path::Path;

use crate::color::Compiled;
use crate::vips::{Bytes, Decode, ImageError, Jpeg, Photo, Pixels, Size, session};

const THUMB_SIZE: u32 = 360;
const PREVIEW_SIZE: u32 = 1600;

/// JPEG 97 without chroma subsampling (4:4:4).
const EDIT: Jpeg = Jpeg { quality: 97, full_chroma: true };

type Result<T> = std::result::Result<T, ImageError>;

/// Packed 8-bit sRGB: EXIF orientation applied, embedded profile converted, alpha dropped (like
/// Pillow's `convert("RGB")`), grayscale expanded to three channels.
fn decode_rgb(path: &Path, size: Size) -> Result<Pixels> {
    let pixels = Photo::open(path)?.decode(&Decode { size, gray: false })?.pixels()?;
    if pixels.bands == 3 {
        Ok(pixels)
    } else {
        Err(ImageError::Failed(format!("unexpected channel count {}", pixels.bands)))
    }
}

/// The full edit. The only metadata kept is the Lume mark; GPS and the rest go.
pub fn edit(path: &Path, compiled: &Compiled) -> Result<Bytes> {
    session(|| {
        let mut pixels = decode_rgb(path, Size::Full)?;
        compiled.apply(&mut pixels.data, pixels.width, pixels.height);
        pixels.jpeg(&EDIT, Some(&compiled.mark))
    })
}

/// The photo at preview size, edited or not. The vignette scales with the
/// image, so it matches the full edit.
pub fn preview(path: &Path, compiled: Option<&Compiled>) -> Result<Bytes> {
    session(|| {
        let mut pixels = decode_rgb(path, Size::Within(PREVIEW_SIZE))?;
        if let Some(compiled) = compiled {
            compiled.apply(&mut pixels.data, pixels.width, pixels.height);
        }
        pixels.jpeg(&EDIT, None)
    })
}

pub fn thumbnail(path: &Path) -> Result<Bytes> {
    session(|| {
        let options = Decode { size: Size::Within(THUMB_SIZE), gray: false };
        let picture = Photo::open(path)?.decode(&options)?;
        picture.jpeg(&Jpeg { quality: 80, full_chroma: false })
    })
}

/// What a scan reads from a photo. All empty for a file that cannot be
/// read: it shows in the gallery and fails, with a message, if applied.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Facts {
    pub lume_mark: Option<String>,
    pub dhash: Option<String>,
    pub pixels: u64,
}

/// The Lume mark in the metadata of a file, if it has one.
pub fn lume_mark(path: &Path) -> Result<Option<String>> {
    session(|| Ok(Photo::open(path)?.exif().and_then(find_lume_mark)))
}

pub fn facts(path: &Path) -> Facts {
    session(|| {
        let Ok(photo) = Photo::open(path) else { return Facts::default() };
        let lume_mark = photo.exif().and_then(find_lume_mark);
        Facts { lume_mark, dhash: dhash(&photo).ok(), pixels: photo.pixels() }
    })
}

/// Finds `lume:<preset>@v<version>` in a raw EXIF block.
fn find_lume_mark(exif: &[u8]) -> Option<String> {
    const PREFIX: &[u8] = b"lume:";
    let mark_at = |start: usize| {
        let rest = exif[start..].strip_prefix(PREFIX)?;
        let id_len = rest
            .iter()
            .take_while(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || **b == b'-')
            .count();
        let (id, rest) = rest.split_at(id_len);
        let digits = rest.strip_prefix(b"@v")?.iter().take_while(|b| b.is_ascii_digit()).count();
        if digits == 0 || id.split(|b| *b == b'-').any(<[u8]>::is_empty) {
            return None;
        }
        let end = start + PREFIX.len() + id_len + 2 + digits;
        String::from_utf8(exif[start..end].to_vec()).ok()
    };
    (0..exif.len()).find_map(mark_at)
}

/// 64-bit difference hash of the upright photo, in hex: a bit is set where a pixel of the 9×8
/// gray thumbnail is brighter than the one to its right. `src/shared/similar.ts` compares them.
fn dhash(photo: &Photo) -> Result<String> {
    let options = Decode { size: Size::Exactly(9, 8), gray: true };
    let gray = photo.decode(&options)?.pixels()?;
    if gray.data.len() != 72 {
        return Err(ImageError::Failed(format!("unexpected dHash size {}", gray.data.len())));
    }
    let bits =
        gray.data.as_chunks::<9>().0.iter().flat_map(|row| row.array_windows().map(|[l, r]| l > r));
    Ok(format!("{:016x}", bits.fold(0u64, |hash, bit| hash << 1 | u64::from(bit))))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use base64::prelude::{BASE64_STANDARD, Engine as _};

    use super::*;
    use crate::files::test_support::{fixtures, names, source};
    use crate::presets::built_in;

    fn dark() -> Compiled {
        Compiled::new(&built_in()[0], None)
    }

    fn pixels(path: &Path) -> (Vec<u8>, usize, usize) {
        session(|| {
            let p = decode_rgb(path, Size::Full).unwrap();
            (p.data.to_vec(), p.width, p.height)
        })
    }

    /// The app's dark-aesthetic must match the approved dark.py script. The references were made
    /// once by dark.py from `fixtures/sources` (see scripts/make-fixtures.mts). Both sides are
    /// JPEG 97 4:4:4, decoded here and compared per channel.
    #[test]
    fn dark_aesthetic_differs_from_dark_py_by_less_than_one_level_per_channel() {
        let dir = tempfile::tempdir().unwrap();
        let sources = names(&fixtures().join("sources"));
        assert!(sources.len() >= 5);
        for name in sources {
            let stem = Path::new(&name).file_stem().unwrap().to_str().unwrap();
            let ours = dir.path().join(&name).with_extension("jpg");
            fs::write(&ours, &*edit(&source(&name), &dark()).unwrap()).unwrap();
            let reference = fixtures().join("dark-aesthetic").join(format!("{stem}.jpg"));
            let ((ours, w, h), (theirs, rw, rh)) = (pixels(&ours), pixels(&reference));
            assert_eq!((w, h), (rw, rh), "{name}");
            let mut sum = [0u64; 3];
            for (i, (a, b)) in ours.iter().zip(&theirs).enumerate() {
                sum[i % 3] += u64::from(a.abs_diff(*b));
            }
            let mean = sum.map(|s| s as f64 / (w * h) as f64);
            assert!(mean.iter().all(|m| *m < 1.0), "{name}: {mean:?}");
        }
    }

    /// Chroma sampling factors of the first component, from the JPEG header: 1×1 is 4:4:4.
    fn sampling(jpeg: &[u8]) -> u8 {
        let frame = jpeg.windows(2).position(|m| matches!(m, [0xff, 0xc0..=0xc2])).unwrap();
        jpeg[frame + 11]
    }

    #[test]
    fn writes_4_4_4_upright_with_only_the_lume_mark_as_metadata() {
        let dir = tempfile::tempdir().unwrap();
        let jpeg = edit(&source("scene.jpg"), &dark()).unwrap();
        assert_eq!(sampling(&jpeg), 0x11);
        assert!(!jpeg.windows(11).any(|w| w == b"ICC_PROFILE"));
        let path = dir.path().join("out.jpg");
        fs::write(&path, &*jpeg).unwrap();
        // scene.jpg is stored 200×300 with orientation 6: upright it is 300×200.
        let (_, width, height) = pixels(&path);
        assert_eq!((width, height), (300, 200));
        assert_eq!(facts(&path).lume_mark.as_deref(), Some("lume:dark-aesthetic@v1"));
        let original = facts(&source("scene.jpg"));
        assert_eq!((original.lume_mark, original.pixels), (None, 300 * 200));
    }

    #[test]
    fn makes_small_upright_thumbnails_and_never_enlarges() {
        let dir = tempfile::tempdir().unwrap();
        let size = |jpeg: &[u8]| {
            let path = dir.path().join("x.jpg");
            fs::write(&path, jpeg).unwrap();
            let (_, w, h) = pixels(&path);
            (w, h)
        };
        let thumb = thumbnail(&source("scene.jpg")).unwrap();
        assert_eq!(size(&thumb), (300, 200));
        assert_eq!(sampling(&thumb), 0x22);
        let small = Size::Within(100);
        let scaled = session(|| {
            let p = decode_rgb(&source("scene.jpg"), small).unwrap();
            (p.width, p.height)
        });
        assert_eq!(scaled, (100, 67));
        assert_eq!(size(&preview(&source("tones.webp"), Some(&dark())).unwrap()), {
            let (_, w, h) = pixels(&source("tones.webp"));
            (w, h)
        });
    }

    fn distance(a: &Facts, b: &Facts) -> u32 {
        let bits = |f: &Facts| u64::from_str_radix(f.dhash.as_ref().unwrap(), 16).unwrap();
        (bits(a) ^ bits(b)).count_ones()
    }

    #[test]
    fn the_dhash_is_close_for_a_resized_copy_and_far_for_another_photo() {
        let dir = tempfile::tempdir().unwrap();
        let copy = dir.path().join("copy.jpg");
        let half = Decode { size: Size::Within(150), gray: false };
        // Upright, at half size and low quality, without the orientation tag.
        session(|| {
            let picture = Photo::open(&source("scene.jpg")).unwrap().decode(&half).unwrap();
            let jpeg = picture.jpeg(&Jpeg { quality: 60, full_chroma: false }).unwrap();
            fs::write(&copy, &*jpeg).unwrap();
        });
        let [scene, copy, noise] =
            [source("scene.jpg"), copy, source("noise.png")].map(|p| facts(&p));
        // 10 is the limit for "similar" in src/shared/similar.ts.
        assert!(distance(&scene, &copy) <= 10);
        assert!(distance(&scene, &noise) > 20);
    }

    #[test]
    fn refuses_what_is_not_an_image() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("fake.jpg");
        fs::write(&path, "not a jpeg").unwrap();
        assert!(matches!(edit(&path, &dark()), Err(ImageError::Unsupported)));
        assert!(matches!(thumbnail(&path), Err(ImageError::Unsupported)));
        assert_eq!(facts(&path), Facts::default());
        // Not one of the formats of the app, whatever the extension says.
        fs::write(&path, r#"<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>"#)
            .unwrap();
        assert!(edit(&path, &dark()).is_err());
        // A photo cut short fails instead of coming out half gray.
        let whole = fs::read(source("scene.jpg")).unwrap();
        fs::write(&path, &whole[..whole.len() / 2]).unwrap();
        assert!(matches!(edit(&path, &dark()), Err(ImageError::Failed(_))));
    }

    /// What the photo holds behind its transparent area is what the full edit writes.
    #[test]
    fn shows_the_color_behind_the_transparency_in_every_size() {
        let dir = tempfile::tempdir().unwrap();
        // 64×64, lossless, all of it (230, 60, 40) and fully transparent.
        let webp = dir.path().join("hidden.webp");
        let bytes = "UklGRiIAAABXRUJQVlA4TBYAAAAvP8APEAdQnpoXJQJAQvj/Xovof+oH";
        fs::write(&webp, BASE64_STANDARD.decode(bytes).unwrap()).unwrap();
        let first =
            |path: &Path, size| session(|| decode_rgb(path, size).unwrap().data[..3].to_vec());
        assert_eq!(first(&webp, Size::Full), [230, 60, 40]);
        assert_eq!(first(&webp, Size::Within(20)), [230, 60, 40]);

        // Transparent at the top right, over (x * 2, y * 2, 255 - x).
        let png = source("alpha.png");
        let small = session(|| decode_rgb(&png, Size::Within(60)).unwrap());
        let at = 50 * 3;
        for (color, expected) in small.data[at..at + 3].iter().zip([201u8, 1, 154]) {
            assert!(color.abs_diff(expected) <= 6, "{:?}", &small.data[at..at + 3]);
        }

        // The gallery shows the photo as the edit does.
        let thumb = dir.path().join("thumb.jpg");
        fs::write(&thumb, &*thumbnail(&webp).unwrap()).unwrap();
        for (color, expected) in first(&thumb, Size::Full).iter().zip([230u8, 60, 40]) {
            assert!(color.abs_diff(expected) <= 4);
        }
    }

    #[test]
    fn shows_and_compares_a_slightly_damaged_photo_that_can_be_edited() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("damaged.jpg");
        let mut jpeg = fs::read(source("scene.jpg")).unwrap();
        let whole = facts(&source("scene.jpg"));
        // Stray bytes before the image data: the decoder only warns about them.
        let data = jpeg.windows(2).position(|m| m == [0xff, 0xda]).unwrap();
        jpeg.splice(data..data, [0; 4]);
        fs::write(&path, jpeg).unwrap();
        assert!(edit(&path, &dark()).is_ok());
        assert_eq!(*thumbnail(&path).unwrap(), *thumbnail(&source("scene.jpg")).unwrap());
        assert_eq!(facts(&path), whole);
    }

    #[test]
    fn finds_the_mark_inside_raw_exif_bytes() {
        let find = |exif: &[u8]| find_lume_mark(exif);
        assert_eq!(
            find(b"Exif\0\0MM\0*lume:dark-aesthetic@v12\0Lume\0").as_deref(),
            Some("lume:dark-aesthetic@v12")
        );
        for none in [&b"Exif\0\0Canon"[..], b"", b"lume:", b"lume:x@v", b"lume:-x@v1", b"lume:@v1"]
        {
            assert_eq!(find(none), None);
        }
        assert_eq!(find(b"lume:lume:x@v1").as_deref(), Some("lume:x@v1"));
    }
}

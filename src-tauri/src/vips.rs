//! The few libvips calls the app needs, over its C API. The DLL is the one
//! that comes with sharp, which the Electron version used: same decoders,
//! same colors, same bytes.

use std::borrow::Cow;
use std::ffi::{CStr, CString, c_char, c_double, c_int, c_void};
use std::fs::File;
use std::ops::{Deref, DerefMut};
use std::path::Path;
use std::ptr::{NonNull, null, null_mut};
use std::sync::Once;

#[derive(Debug)]
pub enum ImageError {
    /// Not an image, or of a format the app does not read.
    Unsupported,
    /// The file could not be opened.
    Io(std::io::Error),
    Failed(String),
}

impl std::fmt::Display for ImageError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unsupported => f.write_str("unsupported format"),
            Self::Io(error) => error.fmt(f),
            Self::Failed(reason) => f.write_str(reason),
        }
    }
}

type Result<T> = std::result::Result<T, ImageError>;

#[repr(C)]
struct VipsImage {
    _private: [u8; 0],
}

#[link(name = "libvips-42.dll", kind = "raw-dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn vips_init(name: *const c_char) -> c_int;
    fn vips_block_untrusted_set(state: c_int);
    fn vips_concurrency_set(threads: c_int);
    fn vips_cache_set_max(operations: c_int);
    fn vips_error_buffer_copy() -> *mut c_char;
    fn vips_error_clear();
    fn vips_thread_shutdown();
    fn g_free(memory: *mut c_void);
    fn g_object_unref(object: *mut c_void);

    fn vips_foreign_find_load(file: *const c_char) -> *const c_char;
    fn vips_image_new_from_file(file: *const c_char, ...) -> *mut VipsImage;
    fn vips_image_new_from_memory(
        data: *const c_void,
        size: usize,
        width: c_int,
        height: c_int,
        bands: c_int,
        format: c_int,
    ) -> *mut VipsImage;
    fn vips_image_write_to_memory(image: *mut VipsImage, size: *mut usize) -> *mut c_void;
    fn vips_image_copy_memory(image: *mut VipsImage) -> *mut VipsImage;

    fn vips_image_get_width(image: *const VipsImage) -> c_int;
    fn vips_image_get_height(image: *const VipsImage) -> c_int;
    fn vips_image_get_bands(image: *const VipsImage) -> c_int;
    fn vips_image_get_format(image: *const VipsImage) -> c_int;
    fn vips_image_get_interpretation(image: *const VipsImage) -> c_int;
    fn vips_image_hasalpha(image: *mut VipsImage) -> c_int;
    fn vips_image_get_orientation(image: *mut VipsImage) -> c_int;
    fn vips_image_get_typeof(image: *const VipsImage, name: *const c_char) -> usize;
    fn vips_image_get_blob(
        image: *const VipsImage,
        name: *const c_char,
        data: *mut *const c_void,
        size: *mut usize,
    ) -> c_int;
    fn vips_image_set_string(image: *mut VipsImage, name: *const c_char, value: *const c_char);

    fn vips_copy(input: *mut VipsImage, out: *mut *mut VipsImage, ...) -> c_int;
    fn vips_rot(input: *mut VipsImage, out: *mut *mut VipsImage, angle: c_int, ...) -> c_int;
    fn vips_flip(input: *mut VipsImage, out: *mut *mut VipsImage, way: c_int, ...) -> c_int;
    fn vips_resize(input: *mut VipsImage, out: *mut *mut VipsImage, by: c_double, ...) -> c_int;
    fn vips_colourspace(input: *mut VipsImage, out: *mut *mut VipsImage, to: c_int, ...) -> c_int;
    fn vips_icc_transform(
        input: *mut VipsImage,
        out: *mut *mut VipsImage,
        profile: *const c_char,
        ...
    ) -> c_int;
    fn vips_extract_band(input: *mut VipsImage, out: *mut *mut VipsImage, at: c_int, ...) -> c_int;
    fn vips_cast(input: *mut VipsImage, out: *mut *mut VipsImage, format: c_int, ...) -> c_int;
    fn vips_premultiply(input: *mut VipsImage, out: *mut *mut VipsImage, ...) -> c_int;
    fn vips_unpremultiply(input: *mut VipsImage, out: *mut *mut VipsImage, ...) -> c_int;
    fn vips_jpegsave_buffer(
        input: *mut VipsImage,
        data: *mut *mut c_void,
        size: *mut usize,
        ...
    ) -> c_int;
}

/// Ends the list of options of a call.
const END: *const c_char = null();

// Values of the C enums, from the libvips headers.
const TRUE: c_int = 1;
const SEQUENTIAL: c_int = 1;
const UCHAR: c_int = 0;
const USHORT: c_int = 2;
const HORIZONTAL: c_int = 0;
const PERCEPTUAL: c_int = 0;

mod space {
    use super::c_int;

    pub const B_W: c_int = 1;
    pub const CMYK: c_int = 15;
    pub const LABS: c_int = 21;
    pub const SRGB: c_int = 22;
    pub const RGB16: c_int = 25;
    pub const GREY16: c_int = 26;
}

/// Runs work that uses libvips, then lets go of what the library kept for this thread. The
/// images must not outlive the closure.
pub fn session<T>(work: impl FnOnce() -> T) -> T {
    static START: Once = Once::new();
    // SAFETY: initialized once, before any other call.
    START.call_once(|| unsafe {
        assert_eq!(vips_init(c"lume".as_ptr()), 0, "libvips could not start");
        // Only the decoders libvips considers safe with files from anywhere.
        vips_block_untrusted_set(TRUE);
        // The app runs one photo per core: threads inside each photo would compete.
        vips_concurrency_set(1);
        vips_cache_set_max(0);
    });
    let result = work();
    // SAFETY: no arguments; the library is initialized.
    unsafe {
        vips_error_clear();
        vips_thread_shutdown();
    }
    result
}

/// The error buffer is shared by all threads: good for a log, not to tell errors apart.
fn failed() -> ImageError {
    // SAFETY: the copy is a valid C string that belongs to us.
    unsafe {
        let text = vips_error_buffer_copy();
        let message = CStr::from_ptr(text).to_string_lossy().trim().to_owned();
        g_free(text.cast());
        ImageError::Failed(message)
    }
}

#[repr(C)]
#[derive(Default)]
struct MemoryStatus {
    length: u32,
    load: u32,
    total: u64,
    free: u64,
    /// Page file, address space and what is left of each.
    others: [u64; 5],
}

#[link(name = "kernel32.dll", kind = "raw-dylib", modifiers = "+verbatim")]
unsafe extern "system" {
    fn GlobalMemoryStatusEx(status: *mut MemoryStatus) -> c_int;
}

/// Physical memory nobody is using, in bytes: the decoded photos have to fit in it. No limit if
/// Windows does not say.
pub fn free_memory() -> u64 {
    let mut status =
        MemoryStatus { length: size_of::<MemoryStatus>() as u32, ..MemoryStatus::default() };
    // SAFETY: the structure has the layout Windows documents, and its length is filled in.
    if unsafe { GlobalMemoryStatusEx(&mut status) } == 0 { u64::MAX } else { status.free }
}

/// Memory allocated by libvips.
pub struct Bytes {
    data: NonNull<u8>,
    len: usize,
}

impl Bytes {
    fn new(data: *mut c_void, len: usize) -> Result<Self> {
        NonNull::new(data.cast()).map(|data| Self { data, len }).ok_or_else(failed)
    }
}

impl Deref for Bytes {
    type Target = [u8];

    fn deref(&self) -> &[u8] {
        // SAFETY: `len` bytes that only this value owns.
        unsafe { std::slice::from_raw_parts(self.data.as_ptr(), self.len) }
    }
}

impl DerefMut for Bytes {
    fn deref_mut(&mut self) -> &mut [u8] {
        // SAFETY: as above, and borrowed exclusively.
        unsafe { std::slice::from_raw_parts_mut(self.data.as_ptr(), self.len) }
    }
}

impl Drop for Bytes {
    fn drop(&mut self) {
        // SAFETY: allocated by glib and freed once.
        unsafe { g_free(self.data.as_ptr().cast()) }
    }
}

struct Image(NonNull<VipsImage>);

impl Drop for Image {
    fn drop(&mut self) {
        // SAFETY: this value holds one reference.
        unsafe { g_object_unref(self.0.as_ptr().cast()) }
    }
}

/// Calls a libvips operation that makes a new image: `op!(vips_cast(image, UCHAR))`.
macro_rules! op {
    ($call:ident($image:expr $(, $arg:expr)*)) => {{
        let mut out = null_mut();
        // SAFETY: a live image and arguments of the types the operation declares.
        let code = unsafe { $call($image.0.as_ptr(), &mut out $(, $arg)*, END) };
        if code == 0 { Image::new(out) } else { Err(failed()) }
    }};
}

impl Image {
    fn new(image: *mut VipsImage) -> Result<Self> {
        NonNull::new(image).map(Self).ok_or_else(failed)
    }

    fn ptr(&self) -> *mut VipsImage {
        self.0.as_ptr()
    }

    fn width(&self) -> c_int {
        // SAFETY: a live image, as in the functions below.
        unsafe { vips_image_get_width(self.ptr()) }
    }

    fn height(&self) -> c_int {
        // SAFETY: see `width`.
        unsafe { vips_image_get_height(self.ptr()) }
    }

    fn bands(&self) -> c_int {
        // SAFETY: see `width`.
        unsafe { vips_image_get_bands(self.ptr()) }
    }

    fn format(&self) -> c_int {
        // SAFETY: see `width`.
        unsafe { vips_image_get_format(self.ptr()) }
    }

    fn space(&self) -> c_int {
        // SAFETY: see `width`.
        unsafe { vips_image_get_interpretation(self.ptr()) }
    }

    fn has_alpha(&self) -> bool {
        // SAFETY: see `width`.
        unsafe { vips_image_hasalpha(self.ptr()) != 0 }
    }

    fn has(&self, name: &CStr) -> bool {
        // SAFETY: see `width`.
        unsafe { vips_image_get_typeof(self.ptr(), name.as_ptr()) != 0 }
    }
}

/// How much damage a file may have and still be read.
#[derive(Clone, Copy)]
pub enum Tolerance {
    /// Refuses errors: what a full edit accepts.
    Errors = 2,
    /// Refuses warnings too.
    Warnings = 3,
}

#[derive(Clone, Copy)]
pub enum Size {
    Full,
    /// The largest side, never enlarging.
    Within(u32),
    /// Exactly this, whatever the proportions.
    Exactly(u32, u32),
}

impl Size {
    /// How many times smaller each side gets.
    fn shrink(self, width: f64, height: f64, sideways: bool) -> (f64, f64) {
        let (x, y) = match self {
            Self::Full => return (1.0, 1.0),
            Self::Within(side) => {
                let by = (width / f64::from(side)).max(height / f64::from(side)).max(1.0);
                (by, by)
            }
            Self::Exactly(w, h) => {
                let (w, h) = if sideways { (h, w) } else { (w, h) };
                (width / f64::from(w), height / f64::from(h))
            }
        };
        (x.min(width), y.min(height))
    }
}

pub struct Decode {
    pub tolerance: Tolerance,
    pub size: Size,
    pub gray: bool,
    pub keep_alpha: bool,
}

/// An image file whose header was read.
pub struct Photo {
    path: CString,
    loader: String,
    header: Image,
}

/// Decoded image: upright, sRGB (or gray), 8 bits.
pub struct Picture(Image);

/// Windows opens a path longer than 259 characters only in this form, which the standard library
/// uses on its own but libvips does not.
fn long_path(path: &str) -> Cow<'_, str> {
    const MAX_PATH: usize = 260;
    if path.encode_utf16().count() < MAX_PATH || path.starts_with(r"\\?\") {
        path.into()
    } else if let Some(share) = path.strip_prefix(r"\\") {
        format!(r"\\?\UNC\{share}").into()
    } else {
        format!(r"\\?\{path}").into()
    }
}

impl Photo {
    pub fn open(file: &Path) -> Result<Self> {
        let path = file.to_str().and_then(|p| CString::new(&*long_path(p)).ok());
        let path = path.ok_or(ImageError::Unsupported)?;
        // SAFETY: a valid C string; the loader's name is static.
        let loader = unsafe {
            let name = vips_foreign_find_load(path.as_ptr());
            if name.is_null() {
                // Locked, gone or forbidden is not the same as broken.
                return Err(File::open(file).err().map_or(ImageError::Unsupported, ImageError::Io));
            }
            CStr::from_ptr(name).to_string_lossy().into_owned()
        };
        let header = load(&path, Tolerance::Errors, Scale::None)?;
        Ok(Self { path, loader, header })
    }

    /// How many pixels it has, from the header.
    pub fn pixels(&self) -> u64 {
        u64::from(self.header.width().unsigned_abs())
            * u64::from(self.header.height().unsigned_abs())
    }

    /// The raw EXIF block.
    pub fn exif(&self) -> Option<&[u8]> {
        let (mut data, mut len) = (null(), 0);
        if !self.header.has(c"exif-data") {
            return None;
        }
        // SAFETY: the block belongs to the image, which outlives the borrow.
        unsafe {
            let code =
                vips_image_get_blob(self.header.ptr(), c"exif-data".as_ptr(), &mut data, &mut len);
            (code == 0 && !data.is_null() && len > 0)
                .then(|| std::slice::from_raw_parts(data.cast(), len))
        }
    }

    /// Quarter turns clockwise, and whether to mirror it after that.
    fn orientation(&self) -> (c_int, bool) {
        // SAFETY: a live image.
        match unsafe { vips_image_get_orientation(self.header.ptr()) } {
            2 => (0, true),
            3 => (2, false),
            4 => (2, true),
            5 => (1, true),
            6 => (1, false),
            7 => (3, true),
            8 => (3, false),
            _ => (0, false),
        }
    }

    /// The order of the steps is sharp's: another one changes the pixels.
    pub fn decode(&self, options: &Decode) -> Result<Picture> {
        let (turns, mirrored) = self.orientation();
        let sideways = turns % 2 == 1;
        let shrink = |image: &Image| {
            options.size.shrink(f64::from(image.width()), f64::from(image.height()), sideways)
        };

        let (x, y) = shrink(&self.header);
        let mut image = load(&self.path, options.tolerance, self.scale_on_load(x.min(y)))?;
        // What is left to shrink after the decoder did its part.
        let (x, y) = shrink(&image);

        let mut wide = false;
        let space = image.space();
        let deep = space == space::RGB16;
        let working = if deep { c"p3" } else { c"srgb" };
        if image.has(c"icc-profile-data") && space != space::LABS && space != space::GREY16 {
            let depth: c_int = if deep { 16 } else { 8 };
            // A broken profile is ignored: the colors stay as they are.
            if let Ok(converted) = op!(vips_icc_transform(
                image,
                working.as_ptr(),
                c"embedded".as_ptr(),
                TRUE,
                c"depth".as_ptr(),
                depth,
                c"intent".as_ptr(),
                PERCEPTUAL
            )) {
                image = converted;
                wide = image.space() == space::RGB16;
            }
        } else if space == space::CMYK {
            image = op!(vips_icc_transform(
                image,
                working.as_ptr(),
                c"input_profile".as_ptr(),
                c"cmyk".as_ptr(),
                c"intent".as_ptr(),
                PERCEPTUAL
            ))?;
        }
        if options.gray {
            image = op!(vips_colourspace(image, space::B_W))?;
        }
        if x != 1.0 || y != 1.0 {
            image = resize(image, x, y, options.gray)?;
        }
        if turns != 0 {
            // Turning reads the pixels out of order, which the decoder cannot do.
            // SAFETY: a live image.
            image = Image::new(unsafe { vips_image_copy_memory(image.ptr()) })?;
            image = op!(vips_rot(image, turns))?;
        }
        if mirrored {
            image = op!(vips_flip(image, HORIZONTAL))?;
        }
        while !options.keep_alpha && image.bands() > 1 && image.has_alpha() {
            image = op!(vips_extract_band(image, 0, c"n".as_ptr(), image.bands() - 1))?;
        }
        if matches!(image.space(), space::RGB16 | space::GREY16) {
            image = op!(vips_cast(image, USHORT))?;
        }
        if wide {
            image = op!(vips_icc_transform(
                image,
                c"srgb".as_ptr(),
                c"input_profile".as_ptr(),
                c"p3".as_ptr(),
                c"intent".as_ptr(),
                PERCEPTUAL
            ))?;
        }
        if !options.gray && image.space() != space::SRGB {
            let from = image.space();
            image = op!(vips_colourspace(image, space::SRGB, c"source_space".as_ptr(), from))?;
        }
        if image.format() != UCHAR {
            image = op!(vips_cast(image, UCHAR))?;
        }
        Ok(Picture(image))
    }

    /// JPEG and WebP decoders shrink while they read, which is much faster.
    fn scale_on_load(&self, shrink: f64) -> Scale {
        if self.loader.contains("Jpeg") {
            let by = [8, 4, 2].into_iter().find(|by| shrink >= f64::from(*by)).unwrap_or(1);
            // Leaves something for the resize, whose filter is better.
            let by = if by > 1 && shrink as c_int == by { by / 2 } else { by };
            if by > 1 { Scale::Jpeg(by) } else { Scale::None }
        } else if self.loader.contains("Webp") && shrink > 1.0 {
            Scale::Webp(1.0 / shrink)
        } else {
            Scale::None
        }
    }
}

enum Scale {
    None,
    Jpeg(c_int),
    Webp(c_double),
}

fn load(path: &CStr, tolerance: Tolerance, scale: Scale) -> Result<Image> {
    let (path, fail_on) = (path.as_ptr(), tolerance as c_int);
    let (access, on) = (c"access".as_ptr(), c"fail_on".as_ptr());
    // SAFETY: options these loaders have, with values of their types.
    Image::new(unsafe {
        match scale {
            Scale::None => vips_image_new_from_file(path, access, SEQUENTIAL, on, fail_on, END),
            Scale::Jpeg(by) => {
                let key = c"shrink".as_ptr();
                vips_image_new_from_file(path, access, SEQUENTIAL, on, fail_on, key, by, END)
            }
            Scale::Webp(by) => {
                let key = c"scale".as_ptr();
                vips_image_new_from_file(path, access, SEQUENTIAL, on, fail_on, key, by, END)
            }
        }
    })
}

/// Transparent pixels must not bleed their hidden color into the others.
fn resize(mut image: Image, x: f64, y: f64, linear: bool) -> Result<Image> {
    const LINEAR: c_int = 1;
    const LANCZOS3: c_int = 5;
    let (format, alpha) = (image.format(), image.has_alpha());
    if alpha {
        image = op!(vips_premultiply(image))?;
        image = op!(vips_cast(image, format))?;
    }
    let kernel = if linear { LINEAR } else { LANCZOS3 };
    let (vscale, key) = (c"vscale".as_ptr(), c"kernel".as_ptr());
    image = op!(vips_resize(image, 1.0 / x, vscale, 1.0 / y, key, kernel))?;
    if alpha {
        image = op!(vips_unpremultiply(image))?;
        image = op!(vips_cast(image, format))?;
    }
    Ok(image)
}

pub struct Jpeg {
    pub quality: i32,
    /// Full color resolution (4:4:4) instead of half (4:2:0).
    pub full_chroma: bool,
}

/// Packed pixels, `bands` bytes each.
pub struct Pixels {
    pub data: Bytes,
    pub width: usize,
    pub height: usize,
    pub bands: usize,
}

impl Picture {
    pub fn pixels(&self) -> Result<Pixels> {
        let mut len = 0;
        // SAFETY: a live image; the memory returned is ours.
        let data = unsafe { vips_image_write_to_memory(self.0.ptr(), &mut len) };
        Ok(Pixels {
            data: Bytes::new(data, len)?,
            width: self.0.width() as usize,
            height: self.0.height() as usize,
            bands: self.0.bands() as usize,
        })
    }

    pub fn jpeg(&self, options: &Jpeg) -> Result<Bytes> {
        save(&self.0, options, false)
    }
}

impl Pixels {
    /// `description` is the only metadata of the file (EXIF ImageDescription).
    pub fn jpeg(&self, options: &Jpeg, description: Option<&str>) -> Result<Bytes> {
        let (width, height, bands) =
            (self.width as c_int, self.height as c_int, self.bands as c_int);
        // SAFETY: `data` outlives the image, which ends with this function.
        let image = Image::new(unsafe {
            let data = self.data.as_ptr().cast();
            vips_image_new_from_memory(data, self.data.len(), width, height, bands, UCHAR)
        })?;
        let image = op!(vips_copy(image, c"interpretation".as_ptr(), space::SRGB))?;
        if let Some(text) = description.and_then(|d| CString::new(d).ok()) {
            // SAFETY: `vips_copy` made this image: its metadata is not shared.
            unsafe {
                let key = c"exif-ifd0-ImageDescription".as_ptr();
                vips_image_set_string(image.ptr(), key, text.as_ptr());
                let key = c"exif-ifd0-Software".as_ptr();
                vips_image_set_string(image.ptr(), key, c"Lume".as_ptr());
            }
        }
        save(&image, options, description.is_some())
    }
}

fn save(image: &Image, options: &Jpeg, keep_exif: bool) -> Result<Bytes> {
    const CHROMA_HALF: c_int = 1;
    const CHROMA_FULL: c_int = 2;
    let chroma = if options.full_chroma { CHROMA_FULL } else { CHROMA_HALF };
    let (mut data, mut len) = (null_mut(), 0);
    // SAFETY: options jpegsave has, with values of their types; the memory returned is ours.
    let code = unsafe {
        vips_jpegsave_buffer(
            image.ptr(),
            &mut data,
            &mut len,
            c"keep".as_ptr(),
            c_int::from(keep_exif),
            c"Q".as_ptr(),
            options.quality,
            c"optimize_coding".as_ptr(),
            TRUE,
            c"subsample_mode".as_ptr(),
            chroma,
            END,
        )
    };
    if code == 0 { Bytes::new(data, len) } else { Err(failed()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_free_memory_of_the_computer() {
        assert_eq!(size_of::<MemoryStatus>(), 64);
        let free = free_memory();
        assert!(free > 0 && free < 1 << 50, "{free}");
    }

    #[test]
    fn only_a_path_too_long_for_windows_changes() {
        let name = "a".repeat(300);
        assert_eq!(long_path(r"C:\fotos\a.jpg"), r"C:\fotos\a.jpg");
        assert_eq!(long_path(&format!(r"C:\{name}")), format!(r"\\?\C:\{name}"));
        assert_eq!(long_path(&format!(r"\\casa\{name}")), format!(r"\\?\UNC\casa\{name}"));
        assert_eq!(long_path(&format!(r"\\?\C:\{name}")), format!(r"\\?\C:\{name}"));
    }
}

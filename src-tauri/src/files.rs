//! Hashes and atomic writes.

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::naming::TMP_SUFFIX;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// SHA-256 of a file's bytes, streamed.
pub fn hash_file(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 256 * 1024];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            return Ok(hex(&hash.finalize()));
        }
        hash.update(&buffer[..read]);
    }
}

pub fn sha256(data: &[u8]) -> String {
    hex(&Sha256::digest(data))
}

pub fn is_sha256(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// The `.tmp` a file is written to before it takes its final name.
pub fn tmp_path(path: &Path) -> PathBuf {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(TMP_SUFFIX);
    tmp.into()
}

/// Writes to `<path>.tmp` and renames over `path` at the end, so a crash or a
/// cancel never leaves a half-written file under the final name.
pub fn write_atomic(path: &Path, data: &[u8]) -> io::Result<()> {
    let tmp = tmp_path(path);
    let written = fs::write(&tmp, data).and_then(|()| fs::rename(&tmp, path));
    if written.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    written
}

#[cfg(test)]
pub mod test_support {
    use std::fs::{File, OpenOptions};
    use std::os::windows::fs::OpenOptionsExt;
    use std::path::{Path, PathBuf};

    pub fn fixtures() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures")
    }

    pub fn source(name: &str) -> PathBuf {
        fixtures().join("sources").join(name)
    }

    /// Opens a file so that nobody else can, while the result lives.
    pub fn lock(path: &Path) -> File {
        OpenOptions::new().read(true).share_mode(0).open(path).unwrap()
    }

    /// Marks a file as one whose content is not in this computer, or takes the mark off.
    pub fn set_cloud_only(path: &Path, cloud: bool) {
        let mark = if cloud { "+O" } else { "-O" };
        let done = std::process::Command::new("attrib").arg(mark).arg(path).output().unwrap();
        // It reports its errors in the output.
        assert!(done.status.success() && done.stdout.is_empty(), "{done:?}");
    }

    /// Names in a folder, sorted.
    pub fn names(dir: &Path) -> Vec<String> {
        let mut names: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::names;
    use super::*;

    #[test]
    fn gives_the_sha256_of_the_bytes() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a"), "abc").unwrap();
        let expected = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert_eq!(hash_file(&dir.path().join("a")).unwrap(), expected);
        assert_eq!(sha256(b"abc"), expected);
        assert!(is_sha256(expected));
        assert!(!is_sha256(&expected.to_uppercase()));
        assert!(!is_sha256(&expected[1..]));
    }

    #[test]
    fn replaces_the_file_and_leaves_no_tmp() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("m.json");
        fs::write(&file, "old").unwrap();
        write_atomic(&file, b"new").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "new");
        assert_eq!(names(dir.path()), ["m.json"]);
    }

    #[test]
    fn cleans_up_the_tmp_when_writing_fails() {
        let dir = tempfile::tempdir().unwrap();
        assert!(write_atomic(&dir.path().join("missing").join("m.json"), b"x").is_err());
        // The final name is taken by a folder: the rename fails.
        fs::create_dir_all(dir.path().join("m.json").join("x")).unwrap();
        assert!(write_atomic(&dir.path().join("m.json"), b"x").is_err());
        assert_eq!(names(dir.path()), ["m.json"]);
    }
}

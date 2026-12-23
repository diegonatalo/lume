//! Names of files and folders. `validate_folder_name` also exists in
//! `src/shared/naming.ts`, to answer while the person types: the two agree
//! through `fixtures/folder-names.json`.

use std::collections::HashSet;

use unicode_normalization::UnicodeNormalization;

/// Input formats the app reads. HEIC is out: the bundled libvips cannot decode it.
const INPUT_EXTENSIONS: [&str; 5] = [".jpg", ".jpeg", ".png", ".webp", ".avif"];

pub const TMP_SUFFIX: &str = ".tmp";
pub const MANIFEST_NAME: &str = ".lume.json";

fn split_extension(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(dot) if dot > 0 => name.split_at(dot),
        _ => (name, ""),
    }
}

/// A top-level file the gallery lists: a supported image that is not a leftover `.tmp`.
pub fn is_input_image(name: &str) -> bool {
    INPUT_EXTENSIONS.contains(&split_extension(name).1.to_lowercase().as_str())
}

/// A bare file name: no folders, not `.` or `..`. Guards names read from a manifest on disk.
pub fn is_plain_file_name(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains(|c: char| matches!(c, '/' | '\\' | ':') || c.is_control())
}

/// Comparison key for file names: Windows ignores case.
pub fn name_key(name: &str) -> String {
    name.nfc().collect::<String>().to_lowercase()
}

/// Picks `<stem>.jpg`, or `<stem>-2.jpg`, `<stem>-3.jpg`... if the name is
/// taken. `taken` holds name keys and is not changed.
pub fn unique_output_name(source: &str, taken: &HashSet<String>) -> String {
    let stem = split_extension(source).0;
    let candidates = (1..).map(|n| match n {
        1 => format!("{stem}.jpg"),
        n => format!("{stem}-{n}.jpg"),
    });
    candidates.into_iter().find(|c| !taken.contains(&name_key(c))).expect("some name is free")
}

/// Length as the page counts it (UTF-16 units).
pub fn text_length(text: &str) -> usize {
    text.encode_utf16().count()
}

fn is_reserved(name: &str) -> bool {
    let base = name.split('.').next().unwrap_or_default().to_lowercase();
    let numbered = |prefix: &str| {
        base.strip_prefix(prefix).is_some_and(|n| n.len() == 1 && n.as_bytes()[0].is_ascii_digit())
    };
    matches!(base.as_str(), "con" | "prn" | "aux" | "nul") || numbered("com") || numbered("lpt")
}

/// A folder name the person may type for the output: one level, portable, not hidden.
/// Gives the reason when it is not.
pub fn validate_folder_name(name: &str) -> Result<(), &'static str> {
    let name = name.trim();
    if name.is_empty() {
        Err("Digite um nome.")
    } else if text_length(name) > 64 {
        Err("Use até 64 caracteres.")
    } else if name.contains(|c: char| r#"<>:"/\|?*"#.contains(c) || c.is_control()) {
        Err("Não use / \\ : * ? \" < > |.")
    } else if name.starts_with('.') {
        Err("O nome não pode começar com ponto.")
    } else if name.ends_with('.') {
        Err("O nome não pode terminar com ponto.")
    } else if is_reserved(name) {
        Err("Esse nome é reservado pelo Windows.")
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::test_support::fixtures;

    #[test]
    fn accepts_the_supported_formats_in_any_case() {
        for name in ["a.jpg", "b.JPEG", "c.png", "d.webp", "e.AVIF"] {
            assert!(is_input_image(name), "{name}");
        }
    }

    #[test]
    fn rejects_heic_other_files_leftovers_and_names_without_an_extension() {
        for name in ["a.heic", "notes.txt", "a.jpg.tmp", ".lume.json", "jpg", ".jpg"] {
            assert!(!is_input_image(name), "{name}");
        }
    }

    #[test]
    fn drops_only_the_last_extension() {
        assert_eq!(split_extension("my.photo.png").0, "my.photo");
        assert_eq!(split_extension("README").0, "README");
    }

    #[test]
    fn counts_up_from_2_while_the_name_is_taken_ignoring_case() {
        let taken = HashSet::from(["foto.jpg", "foto-2.jpg"].map(name_key));
        assert_eq!(unique_output_name("foto.png", &taken), "foto-3.jpg");
        assert_eq!(unique_output_name("outra.png", &taken), "outra.jpg");
        assert_eq!(unique_output_name("FOTO.png", &taken), "FOTO-3.jpg");
    }

    /// The cases the page is tested with too (`src/shared/naming.test.ts`).
    #[test]
    fn agrees_with_the_page_about_folder_names() {
        let text = std::fs::read_to_string(fixtures().join("folder-names.json")).unwrap();
        let cases: Vec<(String, Option<String>)> = serde_json::from_str(&text).unwrap();
        for (name, reason) in cases {
            assert_eq!(validate_folder_name(&name).err(), reason.as_deref(), "{name:?}");
        }
    }
}

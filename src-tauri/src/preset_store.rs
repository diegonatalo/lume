//! The person's presets, one JSON file each in `<data>/presets`, and the
//! imported LUTs in `<data>/presets/cubes`. Invalid files are skipped, never
//! deleted.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;

use crate::color::{Compiled, lut_size_changed};
use crate::cube::{Cube, parse_cube};
use crate::error::{AppError, AppResult};
use crate::files::{is_sha256, sha256, write_atomic};
use crate::presets::{CubeRef, Preset, PresetDraft, built_in, fold, slugify, unique_id};

const MAX_CUBE_BYTES: u64 = 64 * 1024 * 1024;

/// A preset as the page sees it: its definition and whether it ships with the app.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredPreset {
    #[serde(flatten)]
    pub preset: Preset,
    pub built_in: bool,
}

pub struct PresetStore {
    dir: PathBuf,
    /// One change at a time.
    writing: Mutex<()>,
    /// Compiled once per version of the parameters.
    compiled: Mutex<HashMap<String, Arc<Compiled>>>,
    /// Imported LUTs of presets from 0.2.0 or earlier: whether their colors changed since.
    changed: Mutex<HashMap<String, bool>>,
}

fn unknown() -> AppError {
    AppError::new("unknown-preset", "Preset não encontrado.")
}

fn is_built_in(id: &str) -> bool {
    built_in().iter().any(|p| p.id == id)
}

/// At most `max` UTF-16 units, as the page counts.
fn cut(text: &str, max: usize) -> String {
    let mut length = 0;
    let fits = |c: &char| {
        length += c.len_utf16();
        length <= max
    };
    text.chars().take_while(fits).collect()
}

impl PresetStore {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            writing: Mutex::default(),
            compiled: Mutex::default(),
            changed: Mutex::default(),
        }
    }

    /// Names (without `.json`) of the files in the presets folder, in lower case, as Windows
    /// compares them. Also of the ones that are not valid presets or cannot be read now.
    fn file_ids(&self) -> io::Result<HashSet<String>> {
        let entries = match fs::read_dir(&self.dir) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(HashSet::new()),
            entries => entries?,
        };
        let mut ids = HashSet::new();
        for entry in entries {
            let name = entry?.file_name().to_string_lossy().to_lowercase();
            ids.extend(name.strip_suffix(".json").map(str::to_owned));
        }
        Ok(ids)
    }

    fn user_presets(&self) -> Vec<Preset> {
        let read = |entry: fs::DirEntry| {
            let name = entry.file_name().into_string().ok()?;
            let id = name.strip_suffix(".json")?;
            let preset: Preset = serde_json::from_slice(&fs::read(entry.path()).ok()?).ok()?;
            let ok = preset.id == id && preset.is_valid() && !is_built_in(id);
            ok.then(|| self.with_current_version(preset))
        };
        let entries = fs::read_dir(&self.dir).into_iter().flatten().flatten();
        let mut presets: Vec<_> = entries.filter_map(read).collect();
        presets.sort_by_cached_key(|p| (fold(&p.name), p.name.clone(), p.id.clone()));
        presets
    }

    /// After 0.2.0 the LUT of some cubes got finer, which changes the result: a preset saved
    /// before counts as one version later, so the manifests notice it. The file stays as it is
    /// until the person saves the preset.
    fn with_current_version(&self, mut preset: Preset) -> Preset {
        if let Some(cube) = preset.cube.as_mut().filter(|c| !c.aligned)
            && let Some(changed) = self.cube_changed(&cube.sha256)
        {
            cube.aligned = true;
            preset.version += u64::from(changed);
        }
        preset
    }

    /// None if the LUT cannot be read.
    fn cube_changed(&self, hash: &str) -> Option<bool> {
        if let Some(changed) = self.changed.lock().unwrap().get(hash) {
            return Some(*changed);
        }
        let changed = lut_size_changed(self.load_cube(hash).ok()?.lut.size);
        self.changed.lock().unwrap().insert(hash.to_owned(), changed);
        Some(changed)
    }

    /// Presets of the app first, then the person's, by name.
    pub fn list(&self) -> Vec<StoredPreset> {
        let app = built_in().iter().map(|p| StoredPreset { preset: p.clone(), built_in: true });
        let user = self.user_presets().into_iter();
        app.chain(user.map(|preset| StoredPreset { preset, built_in: false })).collect()
    }

    pub fn find(&self, id: &str) -> AppResult<Preset> {
        let presets = self.list().into_iter().map(|p| p.preset);
        presets.into_iter().find(|p| p.id == id).ok_or_else(unknown)
    }

    /// Creates (no id) or updates one of the person's presets. The version goes up only when the
    /// result changes (operations, LUT or vignette), so the manifest of earlier runs notices it;
    /// renaming keeps the version.
    pub fn save(&self, draft: PresetDraft) -> AppResult<StoredPreset> {
        let _writing = self.writing.lock().unwrap();
        self.write(draft)
    }

    /// `save`, for who already holds `writing`.
    fn write(&self, draft: PresetDraft) -> AppResult<StoredPreset> {
        let user = self.user_presets();
        let (id, current) = match draft.id {
            Some(id) if is_built_in(&id) => {
                return Err(AppError::new(
                    "read-only-preset",
                    "Os presets do app não podem ser alterados. Salve como um preset novo.",
                ));
            }
            Some(id) => {
                let current = user.iter().find(|p| p.id == id).ok_or_else(unknown)?;
                (id, Some(current))
            }
            None => {
                let files = self.file_ids()?;
                let app = built_in().iter().map(|p| p.id.as_str());
                let taken = app.chain(files.iter().map(String::as_str)).collect();
                (unique_id(&slugify(&draft.name), &taken), None)
            }
        };
        let mut preset = Preset {
            id,
            version: current.map_or(1, |c| c.version),
            name: draft.name.trim().to_owned(),
            description: draft.description,
            // A new preset starts with the current LUT size.
            cube: draft.cube.map(|cube| {
                let aligned = current.and_then(|c| c.cube.as_ref()).is_none_or(|c| c.aligned);
                CubeRef { aligned, ..cube }
            }),
            operations: draft.operations,
            vignette: draft.vignette,
        };
        if current.is_some_and(|c| c.params() != preset.params()) {
            preset.version += 1;
        }
        if !preset.is_valid() {
            return Err(AppError::invalid_input());
        }
        fs::create_dir_all(&self.dir)?;
        let text = serde_json::to_string_pretty(&preset).map_err(AppError::internal)?;
        write_atomic(&self.dir.join(format!("{}.json", preset.id)), text.as_bytes())?;
        Ok(StoredPreset { preset, built_in: false })
    }

    pub fn remove(&self, id: &str) -> AppResult<()> {
        let _writing = self.writing.lock().unwrap();
        if is_built_in(id) {
            let message = "Os presets do app não podem ser apagados.";
            return Err(AppError::new("read-only-preset", message));
        }
        // Only a listed preset: the id never becomes a path of its own.
        let preset = self.user_presets().into_iter().find(|p| p.id == id).ok_or_else(unknown)?;
        fs::remove_file(self.dir.join(format!("{}.json", preset.id)))?;
        if let Some(cube) = &preset.cube
            && self.is_unused(&cube.sha256)
            && let Err(e) = fs::remove_file(self.cube_path(&cube.sha256))
        {
            eprintln!("[presets] cannot remove the LUT: {e}");
        }
        Ok(())
    }

    /// Whether no preset uses this LUT. False when there is no telling: a file of the folder that
    /// was not read may be a preset that does.
    fn is_unused(&self, hash: &str) -> bool {
        let Ok(files) = self.file_ids() else { return false };
        let presets = self.user_presets();
        let read: HashSet<_> = presets.iter().map(|p| p.id.to_lowercase()).collect();
        let used = |p: &Preset| p.cube.as_ref().is_some_and(|c| c.sha256 == hash);
        files.is_subset(&read) && !presets.iter().any(used)
    }

    fn cube_path(&self, hash: &str) -> PathBuf {
        self.dir.join("cubes").join(format!("{hash}.cube"))
    }

    /// Validates a `.cube` file, keeps a copy and creates a preset that uses it.
    pub fn import_cube(&self, path: &Path) -> AppResult<StoredPreset> {
        if fs::metadata(path)?.len() > MAX_CUBE_BYTES {
            let message = "Arquivo grande demais para uma LUT .cube.";
            return Err(AppError::new("invalid-cube", message));
        }
        let bytes = fs::read(path)?;
        let text = String::from_utf8_lossy(&bytes);
        let cube = parse_cube(&text).map_err(|reason| AppError::new("invalid-cube", reason))?;
        let hash = sha256(text.as_bytes());
        // Until the preset is saved, or deleting another one could take the LUT away.
        let _writing = self.writing.lock().unwrap();
        let stored = self.cube_path(&hash);
        fs::create_dir_all(self.dir.join("cubes"))?;
        write_atomic(&stored, text.as_bytes())?;

        let file = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let stem = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        let name = cut(cube.title.unwrap_or(stem).trim(), 60);
        self.write(PresetDraft {
            id: None,
            name: if name.trim().is_empty() { "LUT importada".into() } else { name },
            description: cut(&format!("LUT importada de {file}."), 200),
            cube: Some(CubeRef { file, sha256: hash, aligned: true }),
            operations: vec![],
            vignette: None,
        })
    }

    pub fn load_cube(&self, hash: &str) -> AppResult<Cube> {
        if !is_sha256(hash) {
            return Err(AppError::invalid_input());
        }
        let bytes = fs::read(self.cube_path(hash)).map_err(|_| {
            AppError::new("invalid-cube", "O arquivo da LUT deste preset não foi encontrado.")
        })?;
        if sha256(&bytes) != hash {
            return Err(AppError::new("invalid-cube", "O arquivo da LUT foi alterado."));
        }
        parse_cube(&String::from_utf8_lossy(&bytes))
            .map_err(|reason| AppError::new("invalid-cube", reason))
    }

    /// The preset ready to use, with its `.cube` data if it has one.
    pub fn compile(&self, preset: &Preset) -> AppResult<Arc<Compiled>> {
        let key = format!("{}:{}", preset.mark(), preset.params_hash());
        if let Some(compiled) = self.compiled.lock().unwrap().get(&key) {
            return Ok(compiled.clone());
        }
        let cube = preset.cube.as_ref().map(|c| self.load_cube(&c.sha256)).transpose()?;
        let compiled = Arc::new(Compiled::new(preset, cube.as_ref()));
        self.compiled.lock().unwrap().insert(key, compiled.clone());
        Ok(compiled)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::files::test_support::{lock, names};
    use crate::presets::{Operation, Vignette};

    fn setup() -> (tempfile::TempDir, PresetStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = PresetStore::new(dir.path().join("presets"));
        (dir, store)
    }

    fn draft() -> PresetDraft {
        serde_json::from_value(json!({
            "name": " Noite azul ", "operations": [{ "type": "saturation", "amount": 0.7 }]
        }))
        .unwrap()
    }

    fn update(id: &str) -> PresetDraft {
        PresetDraft { id: Some(id.into()), ..draft() }
    }

    #[test]
    fn lists_the_presets_of_the_app_first_marked_as_such() {
        let (_dir, store) = setup();
        for name in ["Zebra", "água", "Boreal"] {
            store.save(PresetDraft { name: name.into(), ..draft() }).unwrap();
        }
        let list = store.list();
        assert_eq!(list[0].preset.id, "dark-aesthetic");
        assert!(list[..4].iter().all(|p| p.built_in));
        let user: Vec<_> = list[4..].iter().map(|p| p.preset.name.as_str()).collect();
        assert_eq!(user, ["água", "Boreal", "Zebra"]);
        let json = serde_json::to_value(&list[0]).unwrap();
        assert_eq!((&json["builtIn"], &json["version"]), (&json!(true), &json!(1)));
        assert_eq!(json.get("cube"), None);
    }

    #[test]
    fn creates_a_preset_with_an_id_from_its_name_version_1() {
        let (dir, store) = setup();
        let saved = store.save(draft()).unwrap();
        assert_eq!((saved.preset.id.as_str(), saved.preset.version), ("noite-azul", 1));
        assert!(!saved.built_in);
        assert_eq!(names(&dir.path().join("presets")), ["noite-azul.json"]);
        assert_eq!(store.find("noite-azul").unwrap().name, "Noite azul");
        assert_eq!(store.save(draft()).unwrap().preset.id, "noite-azul-2");
        // Never the id of a preset of the app.
        let dark = PresetDraft { name: "Dark aesthetic".into(), ..draft() };
        assert_eq!(store.save(dark).unwrap().preset.id, "dark-aesthetic-2");
    }

    #[test]
    fn bumps_the_version_only_when_the_result_changes() {
        let (_dir, store) = setup();
        let id = store.save(draft()).unwrap().preset.id;
        let version = |draft| store.save(draft).unwrap().preset.version;
        assert_eq!(version(PresetDraft { name: "Outro nome".into(), ..update(&id) }), 1);
        let operations = vec![Operation::Saturation { amount: 0.6 }];
        assert_eq!(version(PresetDraft { operations, ..update(&id) }), 2);
        let vignette = Some(Vignette { amount: 0.2, start: 0.4, power: 2.0 });
        assert_eq!(version(PresetDraft { vignette, ..update(&id) }), 3);
    }

    #[test]
    fn refuses_to_change_or_delete_presets_of_the_app_and_unknown_ones() {
        let (_dir, store) = setup();
        let code = |r: AppResult<StoredPreset>| r.unwrap_err().code;
        assert_eq!(code(store.save(update("dark-aesthetic"))), "read-only-preset");
        assert_eq!(code(store.save(update("nope"))), "unknown-preset");
        assert_eq!(store.remove("dark-aesthetic").unwrap_err().code, "read-only-preset");
        assert_eq!(store.remove("../settings").unwrap_err().code, "unknown-preset");
        let empty = PresetDraft { name: "  ".into(), ..draft() };
        assert_eq!(code(store.save(empty)), "invalid-input");
    }

    #[test]
    fn deletes_a_preset_of_the_person() {
        let (_dir, store) = setup();
        let id = store.save(draft()).unwrap().preset.id;
        store.remove(&id).unwrap();
        assert_eq!(store.find(&id).unwrap_err().code, "unknown-preset");
    }

    #[test]
    fn skips_invalid_files_and_files_whose_name_does_not_match_the_id() {
        let (dir, store) = setup();
        let presets = dir.path().join("presets");
        fs::create_dir_all(&presets).unwrap();
        let preset = |id: &str| {
            json!({ "id": id, "version": 9, "name": "x", "description": "", "operations": [] })
                .to_string()
        };
        fs::write(presets.join("broken.json"), "{").unwrap();
        fs::write(presets.join("wrong.json"), preset("other")).unwrap();
        fs::write(presets.join("dark-aesthetic.json"), preset("dark-aesthetic")).unwrap();
        assert!(store.list().iter().all(|p| p.built_in));
        assert_eq!(store.find("dark-aesthetic").unwrap().version, 1);
        // One written by the Electron version (whole numbers without a decimal point) is read.
        fs::write(presets.join("mine.json"), preset("mine")).unwrap();
        assert_eq!(store.find("mine").unwrap().version, 9);
        assert_eq!(names(&presets).len(), 4);
    }

    #[test]
    fn never_writes_a_new_preset_over_a_file_it_could_not_read() {
        let (dir, store) = setup();
        let presets = dir.path().join("presets");
        let saved = store.save(draft()).unwrap().preset;
        fs::write(presets.join("Noite-Azul-2.json"), "from a newer version").unwrap();
        // In use by another program for a moment: out of the list, not gone.
        let locked = lock(&presets.join("noite-azul.json"));
        assert_eq!(store.save(draft()).unwrap().preset.id, "noite-azul-3");
        drop(locked);
        assert_eq!(store.find("noite-azul").unwrap(), saved);
        let newer = fs::read_to_string(presets.join("Noite-Azul-2.json")).unwrap();
        assert_eq!(newer, "from a newer version");
    }

    fn cube_file(dir: &tempfile::TempDir, title: &str) -> PathBuf {
        let path = dir.path().join("look.cube");
        let nodes = "0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n";
        fs::write(&path, format!("{title}LUT_3D_SIZE 2\n{nodes}")).unwrap();
        path
    }

    #[test]
    fn imports_a_cube_named_after_its_title_and_keeps_a_copy_by_hash() {
        let (dir, store) = setup();
        let saved = store.import_cube(&cube_file(&dir, "TITLE \"Cinema\"\n")).unwrap().preset;
        assert_eq!((saved.id.as_str(), saved.name.as_str()), ("cinema", "Cinema"));
        assert!(saved.operations.is_empty());
        let cube = saved.cube.clone().unwrap();
        assert_eq!(cube.file, "look.cube");
        let stored = dir.path().join("presets").join("cubes");
        assert_eq!(names(&stored), [format!("{}.cube", cube.sha256)]);
        assert_eq!(store.load_cube(&cube.sha256).unwrap().lut.size, 2);
        assert!(store.compile(&saved).is_ok());
    }

    #[test]
    fn deletes_the_lut_with_the_last_preset_that_uses_it() {
        let (dir, store) = setup();
        let first = store.import_cube(&cube_file(&dir, "TITLE \"X\"\n")).unwrap().preset;
        let second = store.import_cube(&cube_file(&dir, "TITLE \"X\"\n")).unwrap().preset;
        let other = store.import_cube(&cube_file(&dir, "TITLE \"Y\"\n")).unwrap().preset;
        let hash = |p: &Preset| p.cube.clone().unwrap().sha256;
        assert_eq!(hash(&first), hash(&second));
        store.remove(&first.id).unwrap();
        assert!(store.compile(&second).is_ok());
        store.remove(&second.id).unwrap();
        let cubes = dir.path().join("presets").join("cubes");
        assert_eq!(names(&cubes), [format!("{}.cube", hash(&other))]);
    }

    #[test]
    fn keeps_the_lut_while_a_preset_cannot_be_read() {
        let (dir, store) = setup();
        let presets = dir.path().join("presets");
        let saved = store.import_cube(&cube_file(&dir, "")).unwrap().preset;
        let same = store.import_cube(&cube_file(&dir, "")).unwrap().preset;
        let locked = lock(&presets.join(format!("{}.json", same.id)));
        store.remove(&saved.id).unwrap();
        drop(locked);
        assert!(store.compile(&store.find(&same.id).unwrap()).is_ok());

        fs::write(presets.join("newer.json"), "from a newer version").unwrap();
        store.remove(&same.id).unwrap();
        assert_eq!(names(&presets.join("cubes")).len(), 1);
    }

    #[test]
    fn counts_the_finer_lut_as_a_new_version_of_a_preset_saved_before_it() {
        let (dir, store) = setup();
        let import = |size: usize| {
            let nodes = "0.5 0.5 0.5\n".repeat(size.pow(3));
            let path = dir.path().join(format!("look-{size}.cube"));
            fs::write(&path, format!("LUT_3D_SIZE {size}\n{nodes}")).unwrap();
            store.import_cube(&path).unwrap().preset
        };
        for (size, version) in [(25, 4), (17, 3)] {
            let saved = import(size);
            assert_eq!((saved.version, store.find(&saved.id).unwrap().version), (1, 1));
            // As 0.2.0 wrote it, at version 3.
            let hash = &saved.cube.as_ref().unwrap().sha256;
            let old = json!({
                "id": saved.id, "version": 3, "name": saved.name, "description": "",
                "cube": { "file": "look.cube", "sha256": hash }, "operations": []
            });
            let file = dir.path().join("presets").join(format!("{}.json", saved.id));
            fs::write(&file, old.to_string()).unwrap();
            let found = store.find(&saved.id).unwrap();
            assert_eq!(found.version, version);
            assert_eq!(fs::read_to_string(&file).unwrap(), old.to_string());
            // Saved again, it keeps that version: the change counts once.
            let renamed = PresetDraft {
                name: "Outro nome".into(),
                cube: found.cube,
                operations: vec![],
                ..update(&saved.id)
            };
            assert_eq!(store.save(renamed).unwrap().preset.version, version);
            assert_eq!(store.find(&saved.id).unwrap().version, version);
        }
    }

    #[test]
    fn names_the_preset_after_the_file_when_the_cube_has_no_title() {
        let (dir, store) = setup();
        assert_eq!(store.import_cube(&cube_file(&dir, "")).unwrap().preset.name, "look");
    }

    #[test]
    fn rejects_invalid_cubes_with_the_reason() {
        let (dir, store) = setup();
        let path = dir.path().join("bad.cube");
        fs::write(&path, "LUT_3D_SIZE 2\n0 0 0\n").unwrap();
        let error = store.import_cube(&path).unwrap_err();
        assert_eq!(error.code, "invalid-cube");
        assert!(error.message.contains("esperava 8"));
        assert!(!dir.path().join("presets").exists());
    }

    #[test]
    fn refuses_a_stored_cube_that_was_changed_on_disk() {
        let (dir, store) = setup();
        let saved = store.import_cube(&cube_file(&dir, "TITLE \"X\"\n")).unwrap().preset;
        let hash = saved.cube.clone().unwrap().sha256;
        fs::write(store.cube_path(&hash), "LUT_3D_SIZE 2").unwrap();
        assert_eq!(store.load_cube(&hash).unwrap_err().code, "invalid-cube");
        assert_eq!(store.compile(&saved).unwrap_err().code, "invalid-cube");
        assert_eq!(store.load_cube("../../settings").unwrap_err().code, "invalid-input");
    }
}

//! `.lume.json` in each output folder: what the app wrote there, so a second
//! run knows what to skip and what to redo. The format is the one the Electron
//! version wrote: folders edited with it must keep working.

use serde::{Deserialize, Serialize};

use crate::files::is_sha256;
use crate::naming::is_plain_file_name;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestEntry {
    /// Name of the original, in the parent folder.
    pub source: String,
    /// SHA-256 of the original's bytes.
    pub source_hash: String,
    pub preset_id: String,
    pub preset_version: u64,
    pub params_hash: String,
    /// Name of the generated file, in the output folder.
    pub output: String,
    pub created_at: String,
}

/// A file a run is about to write. If the app is killed after writing it and before saving its
/// entry, this is what tells the next run that the file is its own.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Pending {
    pub source: String,
    pub output: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    app: String,
    format: u32,
    pub preset_id: String,
    pub entries: Vec<ManifestEntry>,
    /// Empty except during a run, or after one that was interrupted. Earlier versions ignore it.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pending: Vec<Pending>,
}

impl Manifest {
    pub fn empty(preset_id: &str) -> Self {
        Self {
            app: "lume".into(),
            format: 1,
            preset_id: preset_id.into(),
            entries: vec![],
            pending: vec![],
        }
    }

    /// None if the text is not a valid Lume manifest.
    pub fn parse(text: &str) -> Option<Self> {
        let manifest: Self = serde_json::from_str(text).ok()?;
        let valid = |e: &ManifestEntry| {
            is_plain_file_name(&e.source)
                && is_plain_file_name(&e.output)
                && is_sha256(&e.source_hash)
                && is_sha256(&e.params_hash)
                && !e.preset_id.is_empty()
                && e.preset_version > 0
        };
        let ok = manifest.app == "lume"
            && manifest.format == 1
            && !manifest.preset_id.is_empty()
            && manifest.entries.iter().all(valid)
            && manifest
                .pending
                .iter()
                .all(|p| is_plain_file_name(&p.source) && is_plain_file_name(&p.output));
        ok.then_some(manifest)
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string_pretty(self).expect("a manifest always serializes")
    }

    /// Adds or replaces the entry for the same source name.
    pub fn upsert(&mut self, entry: ManifestEntry) {
        self.pending.retain(|p| p.source != entry.source);
        self.entries.retain(|e| e.source != entry.source);
        self.entries.push(entry);
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;
    use crate::presets::test_support::compat;

    fn entry() -> Value {
        json!({
            "source": "a.png", "sourceHash": "a".repeat(64), "presetId": "dark-aesthetic",
            "presetVersion": 1, "paramsHash": "b".repeat(64), "output": "a.jpg",
            "createdAt": "2026-12-12T00:00:00.000Z"
        })
    }

    fn with(key: &str, value: Value) -> Value {
        let mut entry = entry();
        entry[key] = value;
        json!({ "app": "lume", "format": 1, "presetId": "x", "entries": [entry] })
    }

    #[test]
    fn reads_and_writes_the_manifest_of_the_electron_version_unchanged() {
        let text = compat().manifest;
        let manifest = Manifest::parse(&text).unwrap();
        assert_eq!(manifest.entries.len(), 3);
        assert_eq!(manifest.to_json(), text);
    }

    #[test]
    fn rejects_what_is_not_a_manifest() {
        assert!(Manifest::parse(&with("source", json!("b.png")).to_string()).is_some());
        for bad in [
            json!(null),
            json!("text"),
            json!({ "app": "other", "format": 1, "presetId": "x", "entries": [] }),
            json!({ "app": "lume", "format": 2, "presetId": "x", "entries": [] }),
            with("sourceHash", json!("short")),
            with("output", json!("../../evil.jpg")),
            with("output", json!("C:evil.jpg")),
            with("source", json!("..")),
            with("presetVersion", json!(0)),
            json!({ "app": "lume", "format": 1, "presetId": "x", "entries": [],
                "pending": [{ "source": "a.png", "output": "../a.jpg" }] }),
        ] {
            assert_eq!(Manifest::parse(&bad.to_string()), None, "{bad}");
        }
    }

    #[test]
    fn replaces_the_entry_of_the_same_source() {
        let mut manifest = Manifest::empty("dark-aesthetic");
        let first: ManifestEntry = serde_json::from_value(entry()).unwrap();
        let second = ManifestEntry { source_hash: "c".repeat(64), ..first.clone() };
        manifest.pending = vec![Pending { source: "a.png".into(), output: "a.jpg".into() }];
        manifest.upsert(first);
        manifest.upsert(second.clone());
        assert_eq!(manifest.entries, [second]);
        assert_eq!(manifest.pending, []);
    }
}

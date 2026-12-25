//! A preset is data: a chain of per-pixel color operations (compiled into a
//! 3D LUT) plus an optional vignette, which depends on the pixel position and
//! is applied after the LUT. The ones of the app are the JSON files in
//! `src/shared/presets/`, read by both sides.

use std::collections::HashSet;
use std::sync::LazyLock;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

use crate::files::{is_sha256, sha256};
use crate::naming::text_length;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum Operation {
    /// Warmer (temperature > 0) or cooler, greener (tint < 0) or more magenta. Both in [-1, 1].
    WhiteBalance { temperature: f64, tint: f64 },
    /// out = in * 2^stops
    Exposure { stops: f64 },
    /// Mixes each pixel with its luma: 1 keeps the color, 0 is grayscale.
    Saturation { amount: f64 },
    /// S-curve per channel: > 0 adds contrast, < 0 flattens. In [-1, 1].
    Contrast { amount: f64 },
    /// out = in ^ gamma * gain
    Gamma { gamma: f64, gain: f64 },
    /// out = in + (1 - luma) * rgb: tints the shadows more than the highlights.
    ShadowTint { rgb: [f64; 3] },
    /// out = black + in * (white - black): lifted blacks, contained whites.
    Fade { black: f64, white: f64 },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Vignette {
    /// Darkening at the radius where the falloff reaches 1.
    pub amount: f64,
    /// Normalized radius (0 at the center, 1 at the middle of each edge) where it starts.
    pub start: f64,
    pub power: f64,
}

/// An imported `.cube` LUT, applied before the operations. Stored by content hash.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CubeRef {
    /// Name of the file the person imported (for display).
    pub file: String,
    pub sha256: String,
    /// The version of the preset already counts the change of LUT size after 0.2.0
    /// (`PresetStore::user_presets`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub aligned: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Preset {
    pub id: String,
    pub version: u64,
    pub name: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cube: Option<CubeRef>,
    pub operations: Vec<Operation>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vignette: Option<Vignette>,
}

/// What the editor sends to save a preset: the store assigns the id (when new) and the version.
#[derive(Debug, Clone, Deserialize)]
pub struct PresetDraft {
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub cube: Option<CubeRef>,
    pub operations: Vec<Operation>,
    pub vignette: Option<Vignette>,
}

fn is_preset_id(id: &str) -> bool {
    let part =
        |p: &str| !p.is_empty() && p.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    id.len() <= 48 && id.split('-').all(part)
}

fn is_valid_operation(op: &Operation) -> bool {
    match op {
        Operation::WhiteBalance { temperature, tint } => {
            temperature.abs() <= 1.0 && tint.abs() <= 1.0
        }
        Operation::Exposure { stops } => stops.abs() <= 4.0,
        Operation::Saturation { amount } => (0.0..=4.0).contains(amount),
        Operation::Contrast { amount } => amount.abs() <= 1.0,
        Operation::Gamma { gamma, .. } => *gamma > 0.0 && *gamma <= 10.0,
        Operation::ShadowTint { .. } | Operation::Fade { .. } => true,
    }
}

impl Preset {
    pub fn is_valid(&self) -> bool {
        let vignette =
            |v: &Vignette| (0.0..=1.0).contains(&v.amount) && v.start >= 0.0 && v.power > 0.0;
        let cube = |c: &CubeRef| (1..=255).contains(&text_length(&c.file)) && is_sha256(&c.sha256);
        is_preset_id(&self.id)
            && self.version > 0
            && (1..=60).contains(&text_length(&self.name))
            && text_length(&self.description) <= 200
            && self.cube.as_ref().is_none_or(cube)
            && self.operations.len() <= 32
            && self.operations.iter().all(is_valid_operation)
            && self.vignette.as_ref().is_none_or(vignette)
    }

    /// Mark written into the metadata of every JPEG the app produces: `lume:dark-aesthetic@v1`.
    pub fn mark(&self) -> String {
        format!("lume:{}@v{}", self.id, self.version)
    }

    /// The part of a preset that changes the result (name and description do not).
    pub fn params(&self) -> String {
        let mut params = serde_json::Map::new();
        if let Some(cube) = &self.cube {
            params.insert("cube".into(), cube.sha256.clone().into());
        }
        let json = |v: serde_json::Result<Value>| v.expect("a preset always serializes");
        params.insert("operations".into(), json(serde_json::to_value(&self.operations)));
        if let Some(vignette) = &self.vignette {
            params.insert("vignette".into(), json(serde_json::to_value(vignette)));
        }
        canonical_json(&Value::Object(params))
    }

    /// Kept in the manifests, to tell what has to be redone.
    pub fn params_hash(&self) -> String {
        sha256(self.params().as_bytes())
    }
}

/// JSON with sorted keys and JavaScript's numbers (`1`, not `1.0`): the same
/// parameters give the same text, and hash, as in the Electron version.
fn canonical_json(value: &Value) -> String {
    match value {
        Value::Array(items) => {
            format!("[{}]", items.iter().map(canonical_json).collect::<Vec<_>>().join(","))
        }
        Value::Object(map) => {
            let mut entries: Vec<_> = map.iter().collect();
            entries.sort_by_key(|(key, _)| *key);
            let entry = |(k, v): (&String, &Value)| {
                format!("{}:{}", Value::from(k.as_str()), canonical_json(v))
            };
            format!("{{{}}}", entries.into_iter().map(entry).collect::<Vec<_>>().join(","))
        }
        Value::Number(n) => ryu_js::Buffer::new().format(n.as_f64().unwrap_or_default()).to_owned(),
        other => other.to_string(),
    }
}

static BUILT_IN: LazyLock<Vec<Preset>> = LazyLock::new(|| {
    [
        include_str!("../../src/shared/presets/dark-aesthetic.json"),
        include_str!("../../src/shared/presets/film-warm.json"),
        include_str!("../../src/shared/presets/bw-matte.json"),
        include_str!("../../src/shared/presets/clean-bright.json"),
    ]
    .map(|text| serde_json::from_str(text).expect("the app's presets are valid"))
    .into()
});

/// Presets that ship with the app, in the order the picker shows them.
pub fn built_in() -> &'static [Preset] {
    &BUILT_IN
}

/// Lower case and without accents, for ids and for sorting names.
pub fn fold(text: &str) -> String {
    text.nfd().filter(|c| !is_combining_mark(*c)).collect::<String>().to_lowercase()
}

/// kebab-case id from a display name: "Noite Azul!" -> "noite-azul".
pub fn slugify(name: &str) -> String {
    let folded = fold(name);
    let words = folded.split(|c: char| !c.is_ascii_lowercase() && !c.is_ascii_digit());
    let slug = words.filter(|w| !w.is_empty()).collect::<Vec<_>>().join("-");
    let slug = slug[..slug.len().min(40)].trim_end_matches('-');
    if slug.is_empty() { "preset".into() } else { slug.into() }
}

/// `base`, or `base-2`, `base-3`... the first one not in `taken`.
pub fn unique_id(base: &str, taken: &HashSet<&str>) -> String {
    let mut id = base.to_owned();
    let mut n = 1;
    while taken.contains(id.as_str()) {
        n += 1;
        id = format!("{base}-{n}");
    }
    id
}

#[cfg(test)]
pub mod test_support {
    use base64::prelude::{BASE64_STANDARD, Engine as _};
    use serde::{Deserialize, Deserializer};

    use super::Preset;
    use crate::files::test_support::fixtures;

    fn bytes<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<u8>, D::Error> {
        let text = String::deserialize(d)?;
        BASE64_STANDARD.decode(text).map_err(serde::de::Error::custom)
    }

    /// Recorded once from the Electron version (0.1.0): never regenerate it to make a test pass.
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Compat {
        pub width: usize,
        pub height: usize,
        #[serde(deserialize_with = "bytes")]
        pub input: Vec<u8>,
        pub cube: String,
        pub presets: Vec<CompatPreset>,
        pub slugs: Vec<(String, String)>,
        pub name_keys: Vec<(String, String)>,
        pub manifest: String,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct CompatPreset {
        pub preset: Preset,
        pub params: String,
        pub params_hash: String,
        pub mark: String,
        pub lut_size: usize,
        pub nodes: Vec<f32>,
        #[serde(deserialize_with = "bytes")]
        pub pixels: Vec<u8>,
    }

    pub fn compat() -> Compat {
        let text = std::fs::read_to_string(fixtures().join("compat.json")).unwrap();
        serde_json::from_str(&text).unwrap()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::test_support::compat;
    use super::*;
    use crate::files::test_support::fixtures;
    use crate::naming::name_key;

    #[test]
    fn hashes_the_parameters_as_the_electron_version_did() {
        for case in compat().presets {
            assert_eq!(case.preset.params(), case.params);
            assert_eq!(case.preset.params_hash(), case.params_hash);
        }
    }

    #[test]
    fn folds_names_as_the_electron_version_did() {
        for (name, slug) in compat().slugs {
            assert_eq!(slugify(&name), slug);
            assert!(is_preset_id(&slug));
        }
        for (name, key) in compat().name_keys {
            assert_eq!(name_key(&name), key);
        }
    }

    #[test]
    fn ships_four_valid_looks_dark_aesthetic_first() {
        let ids: Vec<_> = built_in().iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, ["dark-aesthetic", "film-warm", "bw-matte", "clean-bright"]);
        assert!(built_in().iter().all(Preset::is_valid));
        assert_eq!(built_in()[0].version, 1);
    }

    #[test]
    fn the_hash_changes_with_a_parameter_not_with_the_name() {
        let dark = &built_in()[0];
        let renamed = Preset { name: "Other".into(), ..dark.clone() };
        let vignette = Some(Vignette { amount: 0.4, start: 0.35, power: 1.6 });
        let tweaked = Preset { vignette, ..dark.clone() };
        assert_eq!(renamed.params_hash(), dark.params_hash());
        assert_ne!(tweaked.params_hash(), dark.params_hash());
    }

    #[test]
    fn rejects_presets_out_of_the_rules() {
        let with = |key: &str, value: Value| {
            let mut preset = serde_json::to_value(&built_in()[0]).unwrap();
            preset[key] = value;
            serde_json::from_value::<Preset>(preset).is_ok_and(|p| p.is_valid())
        };
        assert!(with("name", json!("x".repeat(60))));
        assert!(with("operations", json!([{ "type": "exposure", "stops": -4 }])));
        for (key, value) in [
            ("id", json!("Com Espaço")),
            ("id", json!("../x")),
            ("id", json!("a--b")),
            ("id", json!("a".repeat(49))),
            ("version", json!(0)),
            ("version", json!(1.5)),
            ("name", json!("")),
            ("name", json!("x".repeat(61))),
            ("description", json!("x".repeat(201))),
            ("cube", json!({ "file": "a.cube", "sha256": "../../x" })),
            ("operations", json!([{ "type": "blur" }])),
            ("operations", json!([{ "type": "exposure", "stops": 5 }])),
            ("operations", json!([{ "type": "gamma", "gamma": 0, "gain": 1 }])),
            ("operations", json!(vec![json!({ "type": "exposure", "stops": 1 }); 33])),
            ("vignette", json!({ "amount": 2, "start": 0, "power": 1 })),
            ("vignette", json!({ "amount": 1, "start": 0, "power": 0 })),
        ] {
            assert!(!with(key, value.clone()), "{key}: {value}");
        }
    }

    /// The presets the editor makes with every slider at one end (`adjustments.test.ts`).
    #[test]
    fn accepts_whatever_the_sliders_of_the_editor_make() {
        let text = std::fs::read_to_string(fixtures().join("slider-edges.json")).unwrap();
        let edges: Vec<Value> = serde_json::from_str(&text).unwrap();
        assert_eq!(edges.len(), 2);
        for mut preset in edges {
            for (key, value) in [("id", json!("x")), ("version", json!(1)), ("name", json!("x"))] {
                preset[key] = value;
            }
            preset["description"] = json!("");
            assert!(serde_json::from_value::<Preset>(preset).unwrap().is_valid());
        }
    }

    #[test]
    fn adds_a_counter_while_the_id_is_taken() {
        assert_eq!(unique_id("noite", &HashSet::new()), "noite");
        assert_eq!(unique_id("noite", &HashSet::from(["noite", "noite-2"])), "noite-3");
    }
}

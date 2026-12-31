//! Decides what a run does. Pure: the caller reads the folder and the
//! manifest, and carries out the tasks.

use std::collections::{BTreeSet, HashMap, HashSet};

use serde::Deserialize;

use crate::manifest::{Manifest, ManifestEntry};
use crate::naming::{name_key, unique_output_name};

/// The preset of the run, as the manifest records it.
#[derive(Debug, Clone)]
pub struct PresetRef {
    pub id: String,
    pub version: u64,
    pub params_hash: String,
}

impl PresetRef {
    fn made(&self, entry: &ManifestEntry) -> bool {
        entry.preset_id == self.id
            && entry.preset_version == self.version
            && entry.params_hash == self.params_hash
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct PlanPhoto {
    pub name: String,
    pub hash: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Task {
    pub source: String,
    pub source_hash: String,
    pub output: String,
    /// Exact duplicate: copies this file of the output folder instead of editing again.
    pub copy_from: Option<String>,
}

/// What to do with the edit of a photo whose name now belongs to another original: the same photo
/// corrected or another one, only the person knows.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OriginalsChoice {
    /// Write the new edit over the old one.
    Replace,
    /// Leave the old edit alone and write the new one under a free name.
    Keep,
}

#[derive(Debug, PartialEq)]
pub enum Plan {
    Run {
        tasks: Vec<Task>,
        /// Already done with this original and this preset version.
        skipped: usize,
    },
    /// The folder holds results of another version of the preset: the person decides.
    PresetChanged {
        previous_versions: Vec<u64>,
        /// How many of those results are of photos the person did not include: redoing leaves
        /// them as they are.
        left_out: usize,
    },
    /// These files were made from other originals than the ones now under the same names: the
    /// person decides.
    OriginalsChanged { outputs: Vec<String> },
}

pub struct PlanInput<'a> {
    /// Photos the person included, in gallery order.
    pub photos: &'a [PlanPhoto],
    pub manifest: Option<&'a Manifest>,
    pub preset: &'a PresetRef,
    /// Every file currently in the output folder.
    pub output_files: &'a [String],
    /// Every photo name in the source folder, included or not.
    pub folder_names: &'a [String],
    /// The person chose to redo here the included photos made with another version.
    pub redo_all: bool,
    /// The answer to a previous `OriginalsChanged`.
    pub originals: Option<OriginalsChoice>,
}

/// Results of another version of the preset, or of other parameters under the same version. The
/// ones whose original is gone do not count.
fn of_other_versions<'a>(
    entries: &'a [ManifestEntry],
    preset: &PresetRef,
    folder_names: &[String],
) -> Vec<&'a ManifestEntry> {
    let in_folder: HashSet<_> = folder_names.iter().collect();
    entries.iter().filter(|e| !preset.made(e) && in_folder.contains(&e.source)).collect()
}

/// Whether a run in the folder of this manifest would stop at `Plan::PresetChanged`.
pub fn holds_other_versions(
    manifest: &Manifest,
    preset: &PresetRef,
    folder_names: &[String],
) -> bool {
    !of_other_versions(&manifest.entries, preset, folder_names).is_empty()
}

pub fn plan(input: &PlanInput) -> Plan {
    let PlanInput { photos, preset, .. } = *input;
    let entries = input.manifest.map_or(&[][..], |m| &m.entries);
    let on_disk: HashSet<String> = input.output_files.iter().map(|f| name_key(f)).collect();
    let outdated = of_other_versions(entries, preset, input.folder_names);
    if !outdated.is_empty() && !input.redo_all {
        let included: HashSet<_> = photos.iter().map(|p| &p.name).collect();
        let stays = |e: &ManifestEntry| {
            !included.contains(&e.source) && on_disk.contains(&name_key(&e.output))
        };
        let previous_versions: BTreeSet<_> = outdated.iter().map(|e| e.preset_version).collect();
        return Plan::PresetChanged {
            previous_versions: previous_versions.into_iter().collect(),
            left_out: outdated.iter().filter(|e| stays(e)).count(),
        };
    }

    let by_source: HashMap<&str, &ManifestEntry> =
        entries.iter().map(|e| (e.source.as_str(), e)).collect();
    // Names the run must not hand to another photo: every file already there
    // (made by Lume or not) and every name the manifest promised to an original.
    let mut taken = on_disk.clone();
    taken.extend(entries.iter().map(|e| name_key(&e.output)));
    // Written by a run that was interrupted before it could record them.
    let pending = input.manifest.map_or(&[][..], |m| &m.pending);
    taken.extend(pending.iter().map(|p| name_key(&p.output)));

    let entry_of = |photo: &PlanPhoto| by_source.get(photo.name.as_str()).copied();
    // The file made from the original that had this name before.
    let edit_of_another = |photo: &PlanPhoto| {
        entry_of(photo)
            .filter(|e| e.source_hash != photo.hash && on_disk.contains(&name_key(&e.output)))
            .map(|e| &e.output)
    };
    let changed: Vec<_> = photos.iter().filter_map(edit_of_another).cloned().collect();
    if !changed.is_empty() && input.originals.is_none() {
        return Plan::OriginalsChanged { outputs: changed };
    }
    let kept: HashSet<String> = match input.originals {
        Some(OriginalsChoice::Keep) => changed.iter().map(|output| name_key(output)).collect(),
        _ => HashSet::new(),
    };
    let promised = |photo: &PlanPhoto| {
        let entry = entry_of(photo).map(|e| &e.output);
        entry
            .into_iter()
            .chain(pending.iter().filter(|p| p.source == photo.name).map(|p| &p.output))
            .find(|output| !kept.contains(&name_key(output)))
    };

    let is_up_to_date = |photo: &PlanPhoto| {
        entry_of(photo).is_some_and(|e| {
            e.source_hash == photo.hash && preset.made(e) && on_disk.contains(&name_key(&e.output))
        })
    };

    // Files this run writes over (the photo under that name changed): what they hold now is not
    // what they will hold when the copies are made.
    let rewritten: HashSet<String> = photos
        .iter()
        .filter(|p| !is_up_to_date(p))
        .filter_map(|p| entry_of(p).map(|e| name_key(&e.output)))
        .filter(|output| !kept.contains(output))
        .collect();

    // Output of a finished, current edit per original hash: a duplicate can copy it.
    let mut ready: HashMap<&str, String> = HashMap::new();
    for entry in entries.iter().filter(|e| preset.made(e)) {
        let key = name_key(&entry.output);
        if on_disk.contains(&key) && !rewritten.contains(&key) {
            ready.insert(&entry.source_hash, entry.output.clone());
        }
    }

    let mut tasks = vec![];
    let mut skipped = 0;
    for photo in photos {
        if is_up_to_date(photo) {
            skipped += 1;
            continue;
        }
        // Keep the name this original had; otherwise take a free one.
        let output = promised(photo).cloned().unwrap_or_else(|| {
            let output = unique_output_name(&photo.name, &taken);
            taken.insert(name_key(&output));
            output
        });
        let copy_from =
            ready.get(photo.hash.as_str()).filter(|from| name_key(from) != name_key(&output));
        let copy_from = copy_from.cloned();
        if copy_from.is_none() {
            ready.insert(&photo.hash, output.clone());
        }
        let (source, source_hash) = (photo.name.clone(), photo.hash.clone());
        tasks.push(Task { source, source_hash, output, copy_from });
    }
    Plan::Run { tasks, skipped }
}

/// Folder for a preset version the person wants kept apart.
pub fn versioned_folder_name(preset_id: &str, version: u64) -> String {
    format!("{preset_id}-v{version}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manifest::Pending;

    fn h(c: char) -> String {
        c.to_string().repeat(64)
    }

    fn preset() -> PresetRef {
        PresetRef { id: "dark-aesthetic".into(), version: 1, params_hash: h('a') }
    }

    fn entry(source: &str, hash: char, output: &str) -> ManifestEntry {
        ManifestEntry {
            source: source.into(),
            source_hash: h(hash),
            preset_id: preset().id,
            preset_version: 1,
            params_hash: preset().params_hash,
            output: output.into(),
            created_at: "2026-12-12T00:00:00.000Z".into(),
        }
    }

    struct Case<'a> {
        photos: &'a [(&'a str, char)],
        entries: Vec<ManifestEntry>,
        files: &'a [&'a str],
        redo_all: bool,
        originals: Option<OriginalsChoice>,
        preset: PresetRef,
    }

    fn case<'a>(photos: &'a [(&'a str, char)]) -> Case<'a> {
        let (entries, originals) = (vec![], None);
        Case { photos, entries, files: &[], redo_all: false, originals, preset: preset() }
    }

    impl Case<'_> {
        fn plan(self) -> Plan {
            let photos: Vec<_> = self
                .photos
                .iter()
                .map(|(name, hash)| PlanPhoto { name: (*name).into(), hash: h(*hash) })
                .collect();
            let mut manifest = Manifest::empty(&self.preset.id);
            manifest.entries = self.entries;
            plan(&PlanInput {
                photos: &photos,
                manifest: Some(&manifest).filter(|m| !m.entries.is_empty()),
                preset: &self.preset,
                output_files: &self.files.iter().map(|f| f.to_string()).collect::<Vec<_>>(),
                folder_names: &photos.iter().map(|p| p.name.clone()).collect::<Vec<_>>(),
                redo_all: self.redo_all,
                originals: self.originals,
            })
        }

        /// The tasks as `source > output` (edit) or `source > output < copied`, and the skipped.
        fn run(self) -> (Vec<String>, usize) {
            let Plan::Run { tasks, skipped } = self.plan() else { panic!("expected a run") };
            let line = |t: Task| {
                let copied = t.copy_from.map(|from| format!(" < {from}")).unwrap_or_default();
                format!("{} > {}{copied}", t.source, t.output)
            };
            (tasks.into_iter().map(line).collect(), skipped)
        }
    }

    fn lines(tasks: &[&str], skipped: usize) -> (Vec<String>, usize) {
        (tasks.iter().map(|t| t.to_string()).collect(), skipped)
    }

    #[test]
    fn edits_every_photo_into_stem_jpg_on_the_first_run() {
        let photos = [("a.png", '1'), ("b.jpeg", '2')];
        assert_eq!(case(&photos).run(), lines(&["a.png > a.jpg", "b.jpeg > b.jpg"], 0));
        let Plan::Run { tasks, .. } = case(&photos).plan() else { unreachable!() };
        assert_eq!(tasks[1].source_hash, h('2'));
    }

    #[test]
    fn skips_photos_whose_original_and_preset_version_match_the_manifest() {
        let entries = vec![entry("a.png", '1', "a.jpg")];
        let done = Case { entries, files: &["a.jpg"], ..case(&[("a.png", '1')]) };
        assert_eq!(done.run(), lines(&[], 1));
    }

    #[test]
    fn redoes_only_the_original_that_changed_keeping_its_output_name() {
        let entries = vec![entry("a.png", '1', "a-7.jpg"), entry("b.png", '2', "b.jpg")];
        let files = &["a-7.jpg", "b.jpg"];
        let originals = Some(OriginalsChoice::Replace);
        let changed = Case { entries, files, originals, ..case(&[("a.png", '9'), ("b.png", '2')]) };
        assert_eq!(changed.run(), lines(&["a.png > a-7.jpg"], 1));
    }

    #[test]
    fn asks_before_replacing_the_edit_of_another_original() {
        let edited = || Case {
            entries: vec![entry("a.png", '1', "a.jpg"), entry("b.png", '2', "b.jpg")],
            files: &["a.jpg", "b.jpg"],
            ..case(&[("a.png", '9'), ("b.png", '2'), ("c.png", '3')])
        };
        assert_eq!(edited().plan(), Plan::OriginalsChanged { outputs: vec!["a.jpg".into()] });
        // Redoing what another version made does not answer for the originals.
        let redo = Case { redo_all: true, ..edited() };
        assert_eq!(redo.plan(), Plan::OriginalsChanged { outputs: vec!["a.jpg".into()] });
        let keep = Case { originals: Some(OriginalsChoice::Keep), ..edited() };
        assert_eq!(keep.run(), lines(&["a.png > a-2.jpg", "c.png > c.jpg"], 1));
        // There is nothing to replace.
        assert_eq!(
            Case { files: &["b.jpg"], ..edited() }.run(),
            lines(&["a.png > a.jpg", "c.png > c.jpg"], 1)
        );
    }

    #[test]
    fn copies_the_edit_it_keeps_to_the_same_photo_under_a_new_name() {
        // a.png became z.png, and another photo took its name.
        let entries = vec![entry("a.png", '1', "a.jpg")];
        let originals = Some(OriginalsChoice::Keep);
        let photos = &[("a.png", '9'), ("z.png", '1')];
        let kept = Case { entries, files: &["a.jpg"], originals, ..case(photos) };
        assert_eq!(kept.run(), lines(&["a.png > a-2.jpg", "z.png > z.jpg < a.jpg"], 0));
    }

    #[test]
    fn redoes_a_photo_whose_output_file_was_deleted() {
        let entries = vec![entry("a.png", '1', "a.jpg")];
        assert_eq!(Case { entries, ..case(&[("a.png", '1')]) }.run(), lines(&["a.png > a.jpg"], 0));
    }

    #[test]
    fn gives_foto_2_to_the_second_of_foto_jpg_and_foto_png() {
        assert_eq!(
            case(&[("foto.jpg", '1'), ("foto.png", '2')]).run(),
            lines(&["foto.jpg > foto.jpg", "foto.png > foto-2.jpg"], 0)
        );
    }

    #[test]
    fn keeps_the_names_stable_on_later_runs() {
        let entries =
            vec![entry("foto.jpg", '1', "foto.jpg"), entry("foto.png", '2', "foto-2.jpg")];
        let files = &["foto.jpg", "foto-2.jpg"];
        let originals = Some(OriginalsChoice::Replace);
        let photos = &[("foto.jpg", '1'), ("foto.png", '3')];
        let later = Case { entries, files, originals, ..case(photos) };
        assert_eq!(later.run(), lines(&["foto.png > foto-2.jpg"], 1));
    }

    #[test]
    fn never_takes_the_name_of_a_file_it_did_not_create_ignoring_case() {
        let other = Case { files: &["praia.JPG"], ..case(&[("Praia.png", '1')]) };
        assert_eq!(other.run(), lines(&["Praia.png > Praia-2.jpg"], 0));
    }

    #[test]
    fn does_not_hand_out_a_name_promised_to_another_original_even_if_its_file_is_gone() {
        let entries = vec![entry("a.png", '1', "a.jpg")];
        assert_eq!(
            Case { entries, ..case(&[("a.webp", '5')]) }.run(),
            lines(&["a.webp > a-2.jpg"], 0)
        );
    }

    #[test]
    fn writes_again_the_file_an_interrupted_run_left_without_an_entry() {
        let photos = [PlanPhoto { name: "a.png".into(), hash: h('1') }];
        let mut manifest = Manifest::empty("dark-aesthetic");
        manifest.pending = vec![Pending { source: "a.png".into(), output: "a.jpg".into() }];
        let output = |source: &str| {
            let photos = [PlanPhoto { name: source.into(), ..photos[0].clone() }];
            let planned = plan(&PlanInput {
                photos: &photos,
                manifest: Some(&manifest),
                preset: &preset(),
                output_files: &["a.jpg".into()],
                folder_names: &["a.png".into(), "a.webp".into()],
                redo_all: false,
                originals: None,
            });
            let Plan::Run { tasks, .. } = planned else { panic!("expected a run") };
            tasks[0].output.clone()
        };
        assert_eq!(output("a.png"), "a.jpg");
        // It belongs to that original only.
        assert_eq!(output("a.webp"), "a-2.jpg");
    }

    #[test]
    fn edits_an_exact_duplicate_once_and_copies_the_result() {
        assert_eq!(
            case(&[("a.jpg", '1'), ("a copy.jpg", '1'), ("b.jpg", '2')]).run(),
            lines(&["a.jpg > a.jpg", "a copy.jpg > a copy.jpg < a.jpg", "b.jpg > b.jpg"], 0)
        );
    }

    #[test]
    fn copies_a_duplicate_from_a_result_made_in_an_earlier_run() {
        let entries = vec![entry("a.jpg", '1', "a.jpg")];
        let again = Case { entries, files: &["a.jpg"], ..case(&[("a.jpg", '1'), ("z.jpg", '1')]) };
        assert_eq!(again.run(), lines(&["z.jpg > z.jpg < a.jpg"], 1));
    }

    #[test]
    fn never_copies_from_a_file_the_same_run_writes_over() {
        // a.png and b.png swapped names since the last run.
        let entries = vec![entry("a.png", '1', "a.jpg"), entry("b.png", '2', "b.jpg")];
        let files = &["a.jpg", "b.jpg"];
        let originals = Some(OriginalsChoice::Replace);
        let swapped = Case { entries, files, originals, ..case(&[("a.png", '2'), ("b.png", '1')]) };
        assert_eq!(swapped.run(), lines(&["a.png > a.jpg", "b.png > b.jpg"], 0));
    }

    #[test]
    fn edits_a_renamed_photo_again_when_its_old_name_now_belongs_to_another_one() {
        // a.png became c.png, and a new photo took the name a.png.
        let entries = vec![entry("a.png", '1', "a.jpg")];
        let photos = &[("a.png", '9'), ("c.png", '1')];
        let originals = Some(OriginalsChoice::Replace);
        let renamed = Case { entries, files: &["a.jpg"], originals, ..case(photos) };
        assert_eq!(renamed.run(), lines(&["a.png > a.jpg", "c.png > c.jpg"], 0));
    }

    #[test]
    fn asks_before_touching_results_of_another_preset_version() {
        let entries = vec![entry("a.png", '1', "a.jpg")];
        let preset = PresetRef { version: 2, params_hash: h('b'), ..preset() };
        let newer = Case { entries, files: &["a.jpg"], preset, ..case(&[("a.png", '1')]) };
        assert_eq!(newer.plan(), Plan::PresetChanged { previous_versions: vec![1], left_out: 0 });
    }

    #[test]
    fn treats_changed_parameters_without_a_version_bump_as_a_change_too() {
        let entries = vec![ManifestEntry { params_hash: h('b'), ..entry("a.png", '1', "a.jpg") }];
        let tweaked = Case { entries, files: &["a.jpg"], ..case(&[("a.png", '1')]) };
        assert!(matches!(tweaked.plan(), Plan::PresetChanged { .. }));
    }

    #[test]
    fn redoes_everything_in_place_when_the_person_chooses_to() {
        let entries = vec![ManifestEntry { preset_version: 7, ..entry("a.png", '1', "a.jpg") }];
        let redo = Case { entries, files: &["a.jpg"], redo_all: true, ..case(&[("a.png", '1')]) };
        assert_eq!(redo.run(), lines(&["a.png > a.jpg"], 0));
    }

    #[test]
    fn ignores_old_version_results_whose_original_is_gone() {
        let entries = vec![ManifestEntry { preset_version: 7, ..entry("a.png", '1', "a.jpg") }];
        let gone = Case { entries, files: &["a.jpg"], ..case(&[("b.png", '2')]) };
        assert_eq!(gone.run(), lines(&["b.png > b.jpg"], 0));
    }

    #[test]
    fn names_the_folder_of_a_version() {
        assert_eq!(versioned_folder_name("dark-aesthetic", 2), "dark-aesthetic-v2");
    }
}

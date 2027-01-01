//! A run applies one preset to photos of one folder, in parallel. Every file
//! is written to a `.tmp` and renamed, and the manifest records each photo as
//! it is done: closing the app halfway loses nothing.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, channel};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use time::macros::format_description;

use crate::color::Compiled;
use crate::error::{AppError, AppResult};
use crate::files::{tmp_path, write_atomic};
use crate::folders::{folder_key, folder_name};
use crate::images::lume_mark;
use crate::manifest::{Manifest, ManifestEntry, Pending};
use crate::naming::{MANIFEST_NAME, TMP_SUFFIX, name_key, validate_folder_name};
use crate::plan::{
    OriginalsChoice, Plan, PlanInput, PlanPhoto, PresetRef, Task, holds_other_versions, plan,
    versioned_folder_name,
};
use crate::presets::Preset;
use crate::scan::Scan;
use crate::vips::ImageError;

/// Attempts to save the manifest at the end of a run, when the last write failed.
const MANIFEST_RETRIES: u32 = 5;
const MANIFEST_RETRY_AFTER: Duration = Duration::from_millis(300);

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum JobChoice {
    RedoAll,
    NewFolder,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobRequest {
    pub folder: String,
    pub preset_id: String,
    /// Names of the photos to apply the preset to, in gallery order.
    pub include: Vec<String>,
    /// Answer to a previous `preset-changed`.
    pub choice: Option<JobChoice>,
    /// Answer to a previous `originals-changed`.
    pub originals: Option<OriginalsChoice>,
    /// Output folder name the person typed after `output-taken`.
    pub output_name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case", rename_all_fields = "camelCase")]
pub enum JobStart {
    Started {
        job_id: String,
        output_name: String,
        total: usize,
        skipped: usize,
    },
    /// The output folder holds results of another version of the preset.
    PresetChanged {
        previous_versions: Vec<u64>,
        new_folder_name: String,
        /// How many of those results are of photos left out of this run.
        left_out: usize,
    },
    /// These files of the output folder were made from other originals than the ones now under
    /// the same names.
    OriginalsChanged {
        outputs: Vec<String>,
    },
    /// A folder with that name exists and was not made by Lume (or belongs to another preset).
    OutputTaken {
        output_name: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobProgress {
    pub job_id: String,
    pub done: usize,
    pub total: usize,
    /// Photo just finished.
    pub current: String,
}

/// A run in progress, for a screen that opens in the middle of it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RunningJob {
    pub id: String,
    pub done: usize,
    /// 0 while the run is still being planned.
    pub total: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct JobFailure {
    pub name: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobSummary {
    pub job_id: String,
    pub folder: PathBuf,
    pub output_name: String,
    /// Edited now.
    pub rendered: usize,
    /// Exact duplicates: the edit was copied, not redone.
    pub copied: usize,
    /// Already done in an earlier run with the same original and preset version.
    pub skipped: usize,
    /// With the photos that could not even be read. All the counts add up to what was asked for.
    pub failed: Vec<JobFailure>,
    pub canceled: bool,
    /// Left undone because of the cancel.
    pub remaining: usize,
}

pub enum JobEvent {
    Progress(JobProgress),
    Done(JobSummary),
}

#[derive(Debug)]
pub enum EditError {
    Image(ImageError),
    Io(io::Error),
}

impl From<ImageError> for EditError {
    fn from(error: ImageError) -> Self {
        Self::Image(error)
    }
}

impl From<io::Error> for EditError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

impl std::fmt::Display for EditError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Image(e) => e.fmt(f),
            Self::Io(e) => e.fmt(f),
        }
    }
}

impl EditError {
    /// The reason, for the person.
    fn describe(&self) -> &'static str {
        match self {
            Self::Image(ImageError::Unsupported) => "Formato não suportado ou arquivo corrompido.",
            Self::Image(ImageError::Failed(_)) => "Não foi possível editar esta foto.",
            Self::Image(ImageError::Io(e)) => describe_read(e),
            Self::Io(e) => describe_write(e).unwrap_or("Não foi possível editar esta foto."),
        }
    }
}

const USED: &str = "Sem permissão para gravar ou arquivo em uso.";
const GONE: &str = "A foto não está mais na pasta.";
const UNREADABLE: &str = "Sem permissão para ler esta foto ou ela está em uso por outro programa.";

const CLOUD: &str = "A foto está só na nuvem. Baixe-a e aplique de novo.";

/// Windows: another program has the file open.
fn is_locked(error: &io::Error) -> bool {
    matches!(error.raw_os_error(), Some(32 | 33))
}

/// Why a file could not be written, for the person. None if the system's reason says nothing.
fn describe_write(error: &io::Error) -> Option<&'static str> {
    match error.kind() {
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => Some("Sem espaço em disco."),
        io::ErrorKind::ReadOnlyFilesystem => Some("O disco está protegido contra gravação."),
        io::ErrorKind::PermissionDenied => Some(USED),
        _ if is_locked(error) => Some(USED),
        _ => None,
    }
}

/// The output folder could not be made or prepared.
fn output_failed(error: io::Error) -> AppError {
    match describe_write(&error) {
        Some(reason) => {
            let message = format!("Não foi possível gravar na pasta de saída. {reason}");
            AppError::new("output-failed", message)
        }
        None => error.into(),
    }
}

/// A file of the output folder is there and could not be read now: there is no telling what the
/// folder holds.
fn output_unreadable(dir: &Path, error: &io::Error) -> AppError {
    eprintln!("[jobs] cannot read the output folder: {error}");
    let message = format!(
        "Não foi possível ler a pasta de saída “{}”: um arquivo dela está em uso por outro \
         programa ou sem permissão. Tente de novo em alguns instantes.",
        folder_name(dir)
    );
    AppError::new("output-unreadable", message)
}

/// Why a photo could not be opened, for the person.
fn describe_read(error: &io::Error) -> &'static str {
    match error.kind() {
        io::ErrorKind::NotFound => GONE,
        io::ErrorKind::PermissionDenied => "Sem permissão para ler esta foto.",
        _ if is_locked(error) => "A foto está em uso por outro programa.",
        _ => "Não foi possível ler esta foto.",
    }
}

/// Edits the first file with the preset and writes the second. The app gives `edit_to`.
pub type Edit = dyn Fn(&Path, &Path, &Compiled) -> Result<(), EditError> + Send + Sync;

/// The heavy part: decode, LUT, encode, write.
pub fn edit_to(source: &Path, output: &Path, compiled: &Compiled) -> Result<(), EditError> {
    let jpeg = crate::images::edit(source, compiled)?;
    Ok(fs::write(output, &*jpeg)?)
}

struct Job {
    id: String,
    done: AtomicUsize,
    total: AtomicUsize,
    canceled: AtomicBool,
}

impl Job {
    fn is_canceled(&self) -> bool {
        self.canceled.load(Ordering::Relaxed)
    }
}

/// One run per folder at a time.
#[derive(Default)]
pub struct Jobs {
    /// By `folder_key`.
    running: Mutex<HashMap<String, Arc<Job>>>,
}

/// What a run needs, besides what the person asked for.
pub struct Setup<'a> {
    pub preset: &'a Preset,
    pub compiled: Arc<Compiled>,
    pub edit: Arc<Edit>,
    pub threads: usize,
    /// Free memory of the computer, in bytes.
    pub memory: u64,
}

/// How many photos to edit at a time: up to `threads`, as long as the largest ones fit together
/// in the memory. `pixels` has the size of each photo.
fn threads_that_fit(mut pixels: Vec<u64>, threads: usize, memory: u64) -> usize {
    /// The peak of an edit, measured with 50-megapixel JPEG and PNG photos. WebP takes a fifth
    /// more, which the margin below covers.
    const BYTES_PER_PIXEL: u64 = 16;
    // The rest is for the interface and the other programs.
    let mut left = memory / 4 * 3;
    pixels.sort_unstable();
    let fits = pixels.iter().rev().take_while(|pixels| {
        let rest = left.checked_sub(pixels.saturating_mul(BYTES_PER_PIXEL));
        left = rest.unwrap_or(0);
        rest.is_some()
    });
    // One at a time always goes.
    fits.take(threads).count().max(1)
}

/// Frees the folder when the run ends or fails to start.
pub struct Reservation {
    jobs: Arc<Jobs>,
    key: String,
    job: Arc<Job>,
}

impl Drop for Reservation {
    fn drop(&mut self) {
        self.jobs.running.lock().unwrap().remove(&self.key);
    }
}

/// What is at `<folder>/<name>`.
enum Output {
    Free,
    Lume {
        manifest: Manifest,
        files: Vec<String>,
        /// What an interrupted run left half written.
        leftovers: Vec<String>,
    },
    Taken,
}

fn inspect_output(dir: &Path, preset: &Preset) -> AppResult<Output> {
    match dir.metadata() {
        Ok(info) if !info.is_dir() => return Ok(Output::Taken),
        Ok(_) => {}
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Output::Free),
        Err(e) => return Err(e.into()),
    }
    let path = dir.join(MANIFEST_NAME);
    let manifest = match fs::read_to_string(&path) {
        Ok(text) => Manifest::parse(&text),
        Err(e)
            if matches!(e.kind(), io::ErrorKind::NotFound | io::ErrorKind::InvalidData)
                || path.is_dir() =>
        {
            None
        }
        Err(e) => return Err(output_unreadable(dir, &e)),
    };
    let Some(mut manifest) = manifest else { return Ok(Output::Taken) };
    if manifest.preset_id != preset.id {
        return Ok(Output::Taken);
    }
    // What an interrupted run wrote and did not record. The rest was never written, or is a file
    // someone else put there since.
    let mark = Some(preset.mark());
    let mut files = file_names(dir)?;
    // Before the files never written leave `pending`: they are the ones with a `.tmp`.
    let leftovers = leftovers(&manifest, &files);
    for pending in std::mem::take(&mut manifest.pending) {
        let path = dir.join(&pending.output);
        match lume_mark(&path) {
            Ok(found) if found == mark => manifest.pending.push(pending),
            Err(ImageError::Io(e)) if e.kind() != io::ErrorKind::NotFound && !path.is_dir() => {
                return Err(output_unreadable(dir, &e));
            }
            _ => {}
        }
    }
    files.retain(|name| name != MANIFEST_NAME && !name.ends_with(TMP_SUFFIX));
    Ok(Output::Lume { manifest, files, leftovers })
}

/// The `.tmp` files of what Lume writes in this folder. Any other is of another program.
fn leftovers(manifest: &Manifest, files: &[String]) -> Vec<String> {
    let entries = manifest.entries.iter().map(|e| e.output.as_str());
    let pending = manifest.pending.iter().map(|p| p.output.as_str());
    let written: HashSet<_> = entries.chain(pending).chain([MANIFEST_NAME]).map(name_key).collect();
    let ours = |file: &&String| {
        file.strip_suffix(TMP_SUFFIX).is_some_and(|name| written.contains(&name_key(name)))
    };
    files.iter().filter(ours).cloned().collect()
}

/// The folder for this version of the preset, apart from the others: the first name that is free
/// or that already holds only this version. A preset deleted and made again under the same name
/// repeats the version of the old one, whose edits may be in the plain name.
fn new_folder_name(
    folder: &Path,
    preset: &Preset,
    preset_ref: &PresetRef,
    folder_names: &[String],
) -> AppResult<String> {
    let plain = versioned_folder_name(&preset.id, preset.version);
    let mut name = plain.clone();
    for n in 2.. {
        match inspect_output(&folder.join(&name), preset)? {
            Output::Free => break,
            Output::Lume { manifest, .. }
                if !holds_other_versions(&manifest, preset_ref, folder_names) =>
            {
                break;
            }
            _ => name = format!("{plain}-{n}"),
        }
    }
    Ok(name)
}

fn file_names(dir: &Path) -> io::Result<Vec<String>> {
    let files = fs::read_dir(dir)?.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_file()));
    Ok(files.map(|e| e.file_name().to_string_lossy().into_owned()).collect())
}

/// The files of a run that the manifest does not know yet.
fn expected_outputs(manifest: &Manifest, tasks: &[Task]) -> Vec<Pending> {
    let entries = manifest.entries.iter().map(|e| (&e.source, &e.output));
    let pending = manifest.pending.iter().map(|p| (&p.source, &p.output));
    let known: HashSet<_> = entries.chain(pending).collect();
    let new = tasks.iter().filter(|t| !known.contains(&(&t.source, &t.output)));
    new.map(|t| Pending { source: t.source.clone(), output: t.output.clone() }).collect()
}

fn remove_leftovers(dir: &Path, leftovers: &[String]) -> io::Result<()> {
    for name in leftovers {
        match fs::remove_file(dir.join(name)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    Ok(())
}

/// Makes the output folder. True if it was not there.
fn make_folder(dir: &Path) -> io::Result<bool> {
    match fs::create_dir(dir) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists && dir.is_dir() => Ok(false),
        Err(e) => Err(e),
    }
}

fn now() -> String {
    let format =
        format_description!("[year]-[month]-[day]T[hour]:[minute]:[second].[subsecond digits:3]Z");
    OffsetDateTime::now_utc().format(format).expect("the date always formats")
}

impl Jobs {
    pub fn reserve(self: &Arc<Self>, folder: &Path) -> AppResult<Reservation> {
        let key = folder_key(folder);
        let mut running = self.running.lock().unwrap();
        if running.contains_key(&key) {
            let message = "Já existe uma aplicação em andamento nesta pasta.";
            return Err(AppError::new("busy", message));
        }
        let job = Arc::new(Job {
            id: uuid::Uuid::new_v4().to_string(),
            done: AtomicUsize::new(0),
            total: AtomicUsize::new(0),
            canceled: AtomicBool::new(false),
        });
        running.insert(key.clone(), job.clone());
        Ok(Reservation { jobs: self.clone(), key, job })
    }

    /// Plans the run and starts it on its own threads. `scan` lists the photos of `folder`,
    /// which the caller already checked.
    pub fn start(
        self: &Arc<Self>,
        folder: &Path,
        request: &JobRequest,
        setup: Setup,
        scan: impl FnOnce() -> io::Result<Scan>,
        listener: impl Fn(JobEvent) + Send + Sync + 'static,
    ) -> AppResult<JobStart> {
        let preset = setup.preset;
        // None: a new folder, whose name depends on what is there.
        let named = match (&request.output_name, request.choice) {
            (Some(name), _) => Some(name.trim()),
            (None, Some(JobChoice::NewFolder)) => None,
            (None, _) => Some(preset.id.as_str()),
        };
        if let Some(name) = named {
            validate_folder_name(name)
                .map_err(|reason| AppError::new("invalid-output-name", reason))?;
        }

        // Before anything slow, so a double click cannot start two runs.
        let reservation = self.reserve(folder)?;
        let Scan { photos, unreadable, cloud_only } = scan()?;
        let by_name: HashMap<_, _> = photos.iter().map(|p| (p.name.as_str(), p)).collect();
        let mut seen = HashSet::new();
        let (mut included, mut failed) = (vec![], vec![]);
        for name in request.include.iter().filter(|name| seen.insert(name.as_str())) {
            if let Some(photo) = by_name.get(name.as_str()) {
                included.push(PlanPhoto { name: photo.name.clone(), hash: photo.hash.clone() });
            } else {
                let message = match name {
                    name if unreadable.contains(name) => UNREADABLE,
                    name if cloud_only.contains(name) => CLOUD,
                    _ => GONE,
                };
                failed.push(JobFailure { name: name.clone(), message: message.into() });
            }
        }
        if included.is_empty() {
            return Err(if failed.is_empty() {
                AppError::new("nothing-selected", "Nenhuma foto selecionada.")
            } else {
                let message = "Nenhuma das fotos selecionadas pôde ser lida. Veja se elas \
                    continuam na pasta, se não estão só na nuvem e se não estão em uso por outro \
                    programa.";
                AppError::new("nothing-readable", message)
            });
        }

        let preset_ref = PresetRef {
            id: preset.id.clone(),
            version: preset.version,
            params_hash: preset.params_hash(),
        };
        let read = photos.iter().map(|p| p.name.clone());
        let folder_names: Vec<_> = read.chain(unreadable).chain(cloud_only).collect();
        let output_name = match named {
            Some(name) => name.to_owned(),
            None => new_folder_name(folder, preset, &preset_ref, &folder_names)?,
        };
        let output_dir = folder.join(&output_name);
        let (manifest, files, leftovers) = match inspect_output(&output_dir, preset)? {
            Output::Taken => return Ok(JobStart::OutputTaken { output_name }),
            Output::Lume { manifest, files, leftovers } => (Some(manifest), files, leftovers),
            Output::Free => (None, vec![], vec![]),
        };
        let planned = plan(&PlanInput {
            photos: &included,
            manifest: manifest.as_ref(),
            preset: &preset_ref,
            output_files: &files,
            folder_names: &folder_names,
            redo_all: request.choice == Some(JobChoice::RedoAll),
            originals: request.originals,
        });
        let (tasks, skipped) = match planned {
            Plan::Run { tasks, skipped } => (tasks, skipped),
            Plan::PresetChanged { previous_versions, left_out } => {
                let new_folder_name = new_folder_name(folder, preset, &preset_ref, &folder_names)?;
                return Ok(JobStart::PresetChanged {
                    previous_versions,
                    new_folder_name,
                    left_out,
                });
            }
            Plan::OriginalsChanged { outputs } => {
                return Ok(JobStart::OriginalsChanged { outputs });
            }
        };

        let made = make_folder(&output_dir).map_err(output_failed)?;
        remove_leftovers(&output_dir, &leftovers).map_err(output_failed)?;
        // Saved before the first photo: it claims the folder for Lume, even if the run is canceled
        // right away, and the files about to be written, even if the app is killed.
        let new = manifest.is_none();
        let mut manifest = manifest.unwrap_or_else(|| Manifest::empty(&preset.id));
        let expected = expected_outputs(&manifest, &tasks);
        if new || !expected.is_empty() {
            manifest.pending.extend(expected);
            let saved =
                write_atomic(&output_dir.join(MANIFEST_NAME), manifest.to_json().as_bytes());
            match saved {
                Err(e) if new => {
                    // Without a manifest, the next try would take the folder for someone else's.
                    // Only an empty folder is removed.
                    if made && let Err(e) = fs::remove_dir(&output_dir) {
                        eprintln!("[jobs] cannot remove the new output folder: {e}");
                    }
                    return Err(output_failed(e));
                }
                // Another program has it open: the run saves it again after each photo.
                Err(e) => eprintln!("[jobs] manifest write failed: {e}"),
                Ok(()) => {}
            }
        }

        let (job_id, total) = (reservation.job.id.clone(), tasks.len());
        reservation.job.total.store(total, Ordering::Relaxed);
        let run = Run {
            job: reservation.job.clone(),
            folder: folder.to_owned(),
            output_dir,
            total,
            preset: preset_ref,
            compiled: setup.compiled,
            edit: setup.edit,
            state: Mutex::new(State {
                manifest,
                not_written: HashSet::new(),
                rendered: 0,
                copied: 0,
                done: 0,
                failed,
            }),
            listener: Box::new(listener),
        };
        let edits = tasks.iter().filter(|t| t.copy_from.is_none());
        let pixels = edits.map(|t| by_name[t.source.as_str()].pixels).collect();
        let threads = threads_that_fit(pixels, setup.threads, setup.memory);
        let started =
            JobStart::Started { job_id, output_name: output_name.clone(), total, skipped };
        thread::spawn(move || {
            run.execute(tasks, threads);
            let summary = run.summary(output_name, skipped);
            // Free before the page knows: it may start another run right away.
            drop(reservation);
            (run.listener)(JobEvent::Done(summary));
        });
        Ok(started)
    }

    /// False if the run is no longer going.
    pub fn cancel(&self, job_id: &str) -> bool {
        let running = self.running.lock().unwrap();
        let job = running.values().find(|job| job.id == job_id);
        job.inspect(|job| job.canceled.store(true, Ordering::Relaxed)).is_some()
    }

    pub fn cancel_all(&self) {
        for job in self.running.lock().unwrap().values() {
            job.canceled.store(true, Ordering::Relaxed);
        }
    }

    /// Whether a run is going, in any folder.
    pub fn any_running(&self) -> bool {
        !self.running.lock().unwrap().is_empty()
    }

    /// The run in progress in a folder, if any.
    pub fn current(&self, folder: &Path) -> Option<RunningJob> {
        self.running.lock().unwrap().get(&folder_key(folder)).map(|job| RunningJob {
            id: job.id.clone(),
            done: job.done.load(Ordering::Relaxed),
            total: job.total.load(Ordering::Relaxed),
        })
    }
}

struct State {
    manifest: Manifest,
    /// Results that were not written: a file under that name is from an earlier run.
    not_written: HashSet<String>,
    rendered: usize,
    copied: usize,
    done: usize,
    failed: Vec<JobFailure>,
}

enum Made {
    Edited,
    Copied,
}

struct Run {
    job: Arc<Job>,
    folder: PathBuf,
    output_dir: PathBuf,
    total: usize,
    preset: PresetRef,
    compiled: Arc<Compiled>,
    edit: Arc<Edit>,
    state: Mutex<State>,
    listener: Box<dyn Fn(JobEvent) + Send + Sync>,
}

impl Run {
    fn execute(&self, tasks: Vec<Task>, threads: usize) {
        let (copies, edits): (Vec<_>, Vec<_>) =
            tasks.into_iter().partition(|t| t.copy_from.is_some());
        let next = AtomicUsize::new(0);
        let (changed, changes) = channel();
        thread::scope(|scope| {
            let manifest = scope.spawn(|| self.keep_manifest(changes));
            let edit_all = || {
                while !self.job.is_canceled() {
                    let Some(task) = edits.get(next.fetch_add(1, Ordering::Relaxed)) else { break };
                    self.finish(task, self.edit(task));
                    let _ = changed.send(());
                }
            };
            thread::scope(|scope| {
                for _ in 0..threads.min(edits.len()) {
                    scope.spawn(edit_all);
                }
            });
            // After the edits they copy.
            for task in copies.iter().take_while(|_| !self.job.is_canceled()) {
                self.finish(task, self.copy(task));
                let _ = changed.send(());
            }
            if self.forget_unwritten() {
                let _ = changed.send(());
            }
            drop(changed);
            let _ = manifest.join();
        });
    }

    fn edit(&self, task: &Task) -> Result<Made, EditError> {
        let source = self.folder.join(&task.source);
        self.write(task, |tmp| (self.edit)(&source, tmp, &self.compiled))?;
        Ok(Made::Edited)
    }

    fn copy(&self, task: &Task) -> Result<Made, EditError> {
        let from = task.copy_from.as_ref().filter(|from| {
            // Its edit failed: this one is edited on its own.
            !self.state.lock().unwrap().not_written.contains(*from)
        });
        let Some(from) = from.map(|from| self.output_dir.join(from)) else {
            return self.edit(task);
        };
        match self.write(task, |tmp| Ok(fs::copy(&from, tmp).map(drop)?)) {
            Err(EditError::Io(e)) if e.kind() == io::ErrorKind::NotFound => self.edit(task),
            result => result.map(|()| Made::Copied),
        }
    }

    /// Writes the task's output through its `.tmp`.
    fn write(
        &self,
        task: &Task,
        write: impl FnOnce(&Path) -> Result<(), EditError>,
    ) -> Result<(), EditError> {
        let output = self.output_dir.join(&task.output);
        let tmp = tmp_path(&output);
        let written = write(&tmp).and_then(|()| Ok(fs::rename(&tmp, &output)?));
        if written.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        written
    }

    fn finish(&self, task: &Task, result: Result<Made, EditError>) {
        let mut state = self.state.lock().unwrap();
        state.done += 1;
        self.job.done.store(state.done, Ordering::Relaxed);
        match result {
            Ok(made) => {
                match made {
                    Made::Edited => state.rendered += 1,
                    Made::Copied => state.copied += 1,
                }
                state.manifest.upsert(ManifestEntry {
                    source: task.source.clone(),
                    source_hash: task.source_hash.clone(),
                    preset_id: self.preset.id.clone(),
                    preset_version: self.preset.version,
                    params_hash: self.preset.params_hash.clone(),
                    output: task.output.clone(),
                    created_at: now(),
                });
            }
            Err(e) => {
                eprintln!("[jobs] edit failed: {e}");
                state.not_written.insert(task.output.clone());
                let message = e.describe().to_owned();
                state.failed.push(JobFailure { name: task.source.clone(), message });
            }
        }
        // Still holding the state: the page sees the count only go up.
        (self.listener)(JobEvent::Progress(JobProgress {
            job_id: self.job.id.clone(),
            done: state.done,
            total: self.total,
            current: task.source.clone(),
        }));
    }

    /// Canceled or failed photos: a name with no file is free again. True if there were any.
    fn forget_unwritten(&self) -> bool {
        let pending = &mut self.state.lock().unwrap().manifest.pending;
        let before = pending.len();
        pending.retain(|p| self.output_dir.join(&p.output).exists());
        pending.len() < before
    }

    fn save_manifest(&self) -> io::Result<()> {
        let text = self.state.lock().unwrap().manifest.to_json();
        write_atomic(&self.output_dir.join(MANIFEST_NAME), text.as_bytes())
    }

    /// Saves the manifest as the run changes it, always the latest state. A write that fails
    /// (another program holding the file) is made up for by the next one, or by the last attempts.
    fn keep_manifest(&self, changes: Receiver<()>) {
        let mut saved = Ok(());
        while changes.recv().is_ok() {
            while changes.try_recv().is_ok() {}
            saved = self.save_manifest();
        }
        for _ in 0..MANIFEST_RETRIES {
            if saved.is_ok() {
                return;
            }
            thread::sleep(MANIFEST_RETRY_AFTER);
            saved = self.save_manifest();
        }
        if let Err(e) = saved {
            eprintln!("[jobs] manifest write failed: {e}");
            let message = EditError::Io(e).describe().to_owned();
            let failure = JobFailure { name: MANIFEST_NAME.into(), message };
            self.state.lock().unwrap().failed.push(failure);
        }
    }

    fn summary(&self, output_name: String, skipped: usize) -> JobSummary {
        let state = self.state.lock().unwrap();
        JobSummary {
            job_id: self.job.id.clone(),
            folder: self.folder.clone(),
            output_name,
            rendered: state.rendered,
            copied: state.copied,
            skipped,
            failed: state.failed.clone(),
            canceled: self.job.is_canceled(),
            remaining: self.total - state.done,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::Sender;

    use super::*;
    use crate::files::test_support::{lock, names, set_cloud_only, source};
    use crate::images::facts;
    use crate::presets::{Operation, built_in};
    use crate::scan::Scanner;

    struct Env {
        dir: tempfile::TempDir,
        jobs: Arc<Jobs>,
        preset: Preset,
        edit: Arc<Edit>,
        threads: usize,
    }

    /// A folder with gradient.png, scene.jpg and tones.webp.
    fn env() -> Env {
        let env = Env {
            dir: tempfile::tempdir().unwrap(),
            jobs: Arc::default(),
            preset: built_in()[0].clone(),
            edit: Arc::new(edit_to),
            threads: 2,
        };
        for name in ["gradient.png", "scene.jpg", "tones.webp"] {
            env.add(name, name);
        }
        env
    }

    fn include(request: JobRequest, names: &[&str]) -> JobRequest {
        JobRequest { include: names.iter().map(|n| n.to_string()).collect(), ..request }
    }

    impl Env {
        fn add(&self, fixture: &str, name: &str) {
            fs::copy(source(fixture), self.dir.path().join(name)).unwrap();
        }

        fn out(&self, name: &str) -> PathBuf {
            self.dir.path().join("dark-aesthetic").join(name)
        }

        fn outputs(&self) -> Vec<String> {
            names(&self.dir.path().join("dark-aesthetic"))
        }

        fn manifest(&self) -> Manifest {
            Manifest::parse(&fs::read_to_string(self.out(MANIFEST_NAME)).unwrap()).unwrap()
        }

        /// `source > output` of every entry, sorted.
        fn entries(&self) -> Vec<String> {
            let entries = self.manifest().entries;
            let mut lines: Vec<_> =
                entries.iter().map(|e| format!("{} > {}", e.source, e.output)).collect();
            lines.sort();
            lines
        }

        /// Every photo in the folder.
        fn everything(&self) -> JobRequest {
            JobRequest {
                folder: String::new(),
                preset_id: self.preset.id.clone(),
                include: file_names(self.dir.path()).unwrap(),
                choice: None,
                originals: None,
                output_name: None,
            }
        }

        fn start(&self, request: &JobRequest, events: Sender<JobEvent>) -> AppResult<JobStart> {
            let setup = Setup {
                preset: &self.preset,
                compiled: Arc::new(Compiled::new(&self.preset, None)),
                edit: self.edit.clone(),
                threads: self.threads,
                memory: u64::MAX,
            };
            let folder = self.dir.path();
            let scan = || Scanner::default().scan(folder);
            self.jobs.start(folder, request, setup, scan, move |e| {
                let _ = events.send(e);
            })
        }

        /// Runs to the end.
        fn apply(&self, request: &JobRequest) -> (JobStart, Vec<JobProgress>, JobSummary) {
            let (tx, rx) = channel();
            let start = self.start(request, tx).unwrap();
            let mut progress = vec![];
            for event in rx {
                match event {
                    JobEvent::Progress(p) => progress.push(p),
                    JobEvent::Done(summary) => return (start, progress, summary),
                }
            }
            panic!("the run did not finish: {start:?}");
        }

        fn apply_all(&self) -> JobSummary {
            self.apply(&self.everything()).2
        }

        /// The answer when nothing runs.
        fn refused(&self, request: &JobRequest) -> AppResult<JobStart> {
            self.start(request, channel().0)
        }
    }

    fn counts(s: &JobSummary) -> [usize; 5] {
        [s.rendered, s.copied, s.skipped, s.failed.len(), s.remaining]
    }

    #[test]
    fn edits_every_photo_into_the_preset_folder_and_writes_the_manifest() {
        let env = env();
        let (start, progress, summary) = env.apply(&env.everything());
        let JobStart::Started { job_id, output_name, total: 3, skipped: 0 } = start else {
            panic!("{start:?}")
        };
        assert_eq!((output_name.as_str(), &summary.job_id), ("dark-aesthetic", &job_id));
        assert_eq!(counts(&summary), [3, 0, 0, 0, 0]);
        assert!(!summary.canceled);
        assert_eq!(env.outputs(), [".lume.json", "gradient.jpg", "scene.jpg", "tones.jpg"]);
        assert_eq!(
            env.entries(),
            ["gradient.png > gradient.jpg", "scene.jpg > scene.jpg", "tones.webp > tones.jpg"]
        );
        assert_eq!(progress.iter().map(|p| p.done).collect::<Vec<_>>(), [1, 2, 3]);
        assert!(progress.iter().all(|p| p.total == 3));
        let mark = facts(&env.out("scene.jpg")).lume_mark;
        assert_eq!(mark.as_deref(), Some("lume:dark-aesthetic@v1"));
        // The originals are untouched.
        let original = fs::read(env.dir.path().join("scene.jpg")).unwrap();
        assert_eq!(original, fs::read(source("scene.jpg")).unwrap());
    }

    #[test]
    fn edits_as_many_photos_at_a_time_as_fit_in_the_memory() {
        const GB: u64 = 1 << 30;
        const MP: u64 = 1_000_000;
        let fit = |pixels: &[u64], memory| threads_that_fit(pixels.to_vec(), 15, memory);
        // With memory to spare, only the cores count.
        assert_eq!(fit(&[24 * MP; 50], 16 * GB), 15);
        assert_eq!(fit(&[24 * MP; 50], 4 * GB), 8);
        assert_eq!(fit(&[50 * MP; 50], 4 * GB), 4);
        // One panorama does not slow down a whole folder of small photos.
        let mut mixed = vec![2 * MP; 50];
        mixed[20] = 150 * MP;
        assert_eq!(fit(&mixed, 4 * GB), 15);
        // Always at least one.
        assert_eq!(fit(&[200 * MP; 3], GB), 1);
        assert_eq!(fit(&[], GB), 1);
        assert_eq!(fit(&[u64::MAX; 2], u64::MAX), 1);
    }

    #[test]
    fn writes_the_date_as_the_electron_version_did() {
        let date = now();
        assert_eq!((date.len(), &date[4..5], &date[10..11]), (24, "-", "T"), "{date}");
        assert!(date.ends_with('Z') && &date[19..20] == ".");
    }

    #[test]
    fn redoes_nothing_on_a_second_run() {
        let env = env();
        env.apply_all();
        let before = fs::metadata(env.out("gradient.jpg")).unwrap().modified().unwrap();
        let (start, _, summary) = env.apply(&env.everything());
        assert!(matches!(start, JobStart::Started { total: 0, skipped: 3, .. }));
        assert_eq!(counts(&summary), [0, 0, 3, 0, 0]);
        assert_eq!(fs::metadata(env.out("gradient.jpg")).unwrap().modified().unwrap(), before);
    }

    fn answered(request: JobRequest, originals: OriginalsChoice) -> JobRequest {
        JobRequest { originals: Some(originals), ..request }
    }

    #[test]
    fn redoes_only_an_original_that_changed_once_the_person_agrees() {
        let env = env();
        env.apply_all();
        let before = fs::read(env.out("gradient.jpg")).unwrap();
        env.add("noise.png", "gradient.png");
        let asked = JobStart::OriginalsChanged { outputs: vec!["gradient.jpg".into()] };
        assert_eq!(env.refused(&env.everything()).unwrap(), asked);
        assert_eq!(fs::read(env.out("gradient.jpg")).unwrap(), before);
        assert_eq!(env.jobs.current(env.dir.path()), None);

        let replace = answered(env.everything(), OriginalsChoice::Replace);
        assert_eq!(counts(&env.apply(&replace).2), [1, 0, 2, 0, 0]);
        assert!(env.entries().contains(&"gradient.png > gradient.jpg".into()));
        assert_ne!(fs::read(env.out("gradient.jpg")).unwrap(), before);
        assert_eq!(env.outputs().len(), 4);
    }

    #[test]
    fn keeps_the_edit_of_another_photo_under_the_same_name() {
        let env = env();
        env.apply_all();
        let before = fs::read(env.out("gradient.jpg")).unwrap();
        env.add("noise.png", "gradient.png");
        let keep = answered(env.everything(), OriginalsChoice::Keep);
        assert_eq!(counts(&env.apply(&keep).2), [1, 0, 2, 0, 0]);
        assert_eq!(fs::read(env.out("gradient.jpg")).unwrap(), before);
        assert!(env.entries().contains(&"gradient.png > gradient-2.jpg".into()));
        // From now on there is nothing to ask.
        assert_eq!(counts(&env.apply_all()), [0, 0, 3, 0, 0]);
    }

    #[test]
    fn edits_exact_duplicates_once_and_copies_the_result() {
        let env = env();
        env.add("gradient.png", "gradient copy.png");
        assert_eq!(counts(&env.apply_all()), [3, 1, 0, 0, 0]);
        let read = |name| fs::read(env.out(name)).unwrap();
        assert_eq!(read("gradient copy.jpg"), read("gradient.jpg"));
    }

    #[test]
    fn never_copies_the_result_of_an_earlier_run_when_the_original_failed_now() {
        let mut env = env();
        env.apply(&include(env.everything(), &["scene.jpg"]));
        let before = fs::read(env.out("scene.jpg")).unwrap();
        // scene.jpg becomes another photo, with an exact duplicate, and its first edit fails.
        env.add("alpha.png", "scene.jpg");
        env.add("alpha.png", "twin.png");
        let failed = AtomicBool::new(false);
        env.edit = Arc::new(move |source, output, compiled| {
            if failed.swap(true, Ordering::Relaxed) {
                edit_to(source, output, compiled)
            } else {
                Err(io::Error::other("disk busy").into())
            }
        });
        let both = include(env.everything(), &["scene.jpg", "twin.png"]);
        let (_, _, summary) = env.apply(&answered(both, OriginalsChoice::Replace));
        assert_eq!(counts(&summary), [1, 0, 0, 1, 0]);
        assert_eq!(summary.failed[0].name, "scene.jpg");
        assert_eq!(fs::read(env.out("scene.jpg")).unwrap(), before);
        assert_ne!(fs::read(env.out("twin.jpg")).unwrap(), before);
    }

    #[test]
    fn records_the_whole_run_even_if_the_manifest_was_locked_for_a_moment() {
        let mut env = env();
        // A folder in the way of the .tmp file makes every write fail until it goes.
        let block = env.out(".lume.json.tmp");
        env.edit = Arc::new(move |source, output, compiled| {
            fs::create_dir_all(&block)?;
            edit_to(source, output, compiled)
        });
        let block = env.out(".lume.json.tmp");
        let summary = thread::scope(|scope| {
            scope.spawn(|| {
                thread::sleep(Duration::from_millis(700));
                fs::remove_dir(&block).unwrap();
            });
            env.apply_all()
        });
        assert_eq!(counts(&summary), [3, 0, 0, 0, 0]);
        assert_eq!(env.entries().len(), 3);
        assert_eq!(counts(&env.apply_all()), [0, 0, 3, 0, 0]);
    }

    #[test]
    fn sends_foto_png_to_foto_2_when_foto_jpg_exists() {
        let env = env();
        env.add("noise.png", "scene.png");
        env.apply_all();
        let entries = env.entries();
        assert!(entries.contains(&"scene.jpg > scene.jpg".into()));
        assert!(entries.contains(&"scene.png > scene-2.jpg".into()));
    }

    #[test]
    fn applies_only_to_the_photos_included_in_the_order_given() {
        let mut env = env();
        env.threads = 1;
        // The repeated name changes nothing; the unknown one is only accounted for.
        let names = ["tones.webp", "gradient.png", "../scene.jpg", "tones.webp"];
        let (_, progress, summary) = env.apply(&include(env.everything(), &names));
        assert_eq!(counts(&summary), [2, 0, 0, 1, 0]);
        let order: Vec<_> = progress.iter().map(|p| p.current.as_str()).collect();
        assert_eq!(order, ["tones.webp", "gradient.png"]);
        assert_eq!(env.outputs(), [".lume.json", "gradient.jpg", "tones.jpg"]);
    }

    #[test]
    fn refuses_an_existing_folder_without_a_manifest() {
        let env = env();
        fs::create_dir(env.out("")).unwrap();
        fs::write(env.out("mine.txt"), "not from Lume").unwrap();
        let taken = JobStart::OutputTaken { output_name: "dark-aesthetic".into() };
        assert_eq!(env.refused(&env.everything()).unwrap(), taken);
        assert_eq!(env.outputs(), ["mine.txt"]);
        assert_eq!(env.jobs.current(env.dir.path()), None);

        let elsewhere = JobRequest { output_name: Some(" dark-feed ".into()), ..env.everything() };
        assert_eq!(env.apply(&elsewhere).2.output_name, "dark-feed");
        // The folder of another preset is not this one's either.
        let mut other = env;
        other.preset = built_in()[1].clone();
        let request = JobRequest { output_name: Some("dark-feed".into()), ..other.everything() };
        assert!(matches!(other.refused(&request).unwrap(), JobStart::OutputTaken { .. }));
    }

    /// While it lives, no file can be made in the folders inside `dir`; folders can.
    struct NoNewFiles<'a>(&'a Path);

    impl<'a> NoNewFiles<'a> {
        const EVERYONE: &'static str = "*S-1-1-0";

        fn inside(dir: &'a Path) -> Self {
            Self::icacls(dir, &["/deny", &format!("{}:(CI)(IO)(WD)", Self::EVERYONE)]);
            Self(dir)
        }

        fn icacls(dir: &Path, args: &[&str]) {
            let done = std::process::Command::new("icacls").arg(dir).args(args).output().unwrap();
            assert!(done.status.success(), "{done:?}");
        }
    }

    impl Drop for NoNewFiles<'_> {
        fn drop(&mut self) {
            Self::icacls(self.0, &["/remove:d", Self::EVERYONE]);
        }
    }

    #[test]
    fn leaves_no_folder_behind_when_the_first_manifest_cannot_be_written() {
        let env = env();
        let blocked = NoNewFiles::inside(env.dir.path());
        assert_eq!(env.refused(&env.everything()).unwrap_err().code, "output-failed");
        assert!(!env.out("").exists());
        drop(blocked);
        assert_eq!(counts(&env.apply_all()), [3, 0, 0, 0, 0]);
    }

    #[test]
    fn removes_only_a_folder_it_just_made() {
        let dir = tempfile::tempdir().unwrap();
        let new = dir.path().join("new");
        assert!(make_folder(&new).unwrap());
        assert!(!make_folder(&new).unwrap());
        fs::write(dir.path().join("file"), "x").unwrap();
        assert!(make_folder(&dir.path().join("file")).is_err());
    }

    #[test]
    fn asks_when_the_folder_holds_another_preset_version_then_honors_the_choice() {
        let env = env();
        env.apply_all();
        let mut manifest = env.manifest();
        manifest.entries.iter_mut().for_each(|e| e.preset_version = 99);
        fs::write(env.out(MANIFEST_NAME), manifest.to_json()).unwrap();

        let asked = JobStart::PresetChanged {
            previous_versions: vec![99],
            new_folder_name: "dark-aesthetic-v1".into(),
            left_out: 0,
        };
        assert_eq!(env.refused(&env.everything()).unwrap(), asked);

        let choose = |choice| JobRequest { choice: Some(choice), ..env.everything() };
        let apart = env.apply(&choose(JobChoice::NewFolder)).2;
        assert_eq!((apart.output_name.as_str(), apart.rendered), ("dark-aesthetic-v1", 3));
        assert_eq!(env.apply(&choose(JobChoice::RedoAll)).2.rendered, 3);
        assert!(env.manifest().entries.iter().all(|e| e.preset_version == 1));
    }

    #[test]
    fn runs_one_job_per_folder_at_a_time() {
        let mut env = env();
        let (release, gate) = channel::<()>();
        let gate = Mutex::new(gate);
        env.edit = Arc::new(move |source, output, compiled| {
            // Open once the sender is gone.
            let _ = gate.lock().unwrap().recv();
            edit_to(source, output, compiled)
        });
        let (tx, events) = channel();
        env.start(&env.everything(), tx).unwrap();
        let running = env.jobs.current(env.dir.path()).unwrap();
        assert_eq!((running.done, running.total), (0, 3));
        assert_eq!(env.refused(&env.everything()).unwrap_err().code, "busy");
        let shouted = PathBuf::from(env.dir.path().to_str().unwrap().to_uppercase());
        assert_eq!(env.jobs.reserve(&shouted).err().unwrap().code, "busy");
        assert_eq!(env.jobs.current(&shouted).unwrap().id, running.id);
        drop(release);
        assert!(events.iter().any(|e| matches!(e, JobEvent::Done(_))));
        assert_eq!(env.jobs.current(env.dir.path()), None);
        assert!(!env.jobs.cancel(&running.id));
    }

    #[test]
    fn stops_on_cancel_without_leftovers_and_the_next_run_finishes_the_rest() {
        let mut env = env();
        env.threads = 1;
        let jobs = env.jobs.clone();
        let folder = env.dir.path().to_owned();
        env.edit = Arc::new(move |source, output, compiled| {
            // Cancel while the first photo is finishing.
            assert!(jobs.cancel(&jobs.current(&folder).unwrap().id));
            edit_to(source, output, compiled)
        });
        let summary = env.apply_all();
        assert!(summary.canceled);
        assert_eq!(counts(&summary), [1, 0, 0, 0, 2]);
        assert_eq!(env.manifest().pending, []);
        assert!(env.outputs().iter().all(|n| !n.ends_with(TMP_SUFFIX)));

        env.edit = Arc::new(edit_to);
        assert_eq!(counts(&env.apply_all()), [2, 0, 1, 0, 0]);
    }

    /// The state on disk if the app is killed after the photos are written and before the manifest
    /// is: the one saved when the run started.
    #[test]
    fn makes_no_second_copy_after_the_app_is_killed() {
        let mut env = env();
        env.add("gradient.png", "gradient copy.png");
        let started = Arc::new(Mutex::new(None));
        let (first, path) = (started.clone(), env.out(MANIFEST_NAME));
        env.edit = Arc::new(move |source, output, compiled| {
            first.lock().unwrap().get_or_insert_with(|| fs::read(&path).unwrap());
            edit_to(source, output, compiled)
        });
        env.apply_all();
        let files = env.outputs();
        assert_eq!(env.manifest().pending, []);
        let killed = started.lock().unwrap().clone().unwrap();
        fs::write(env.out(MANIFEST_NAME), &killed).unwrap();
        assert_eq!((env.manifest().entries.len(), env.manifest().pending.len()), (0, 4));

        // Not every photo at once, nor in the same order.
        assert_eq!(
            counts(&env.apply(&include(env.everything(), &["scene.jpg"])).2),
            [1, 0, 0, 0, 0]
        );
        assert_eq!(counts(&env.apply_all()), [2, 1, 1, 0, 0]);
        assert_eq!(env.outputs(), files);
        assert_eq!((env.manifest().entries.len(), env.manifest().pending.len()), (4, 0));
    }

    #[test]
    fn makes_no_second_copy_of_a_kept_edit_after_the_app_is_killed() {
        let mut env = env();
        env.apply_all();
        env.add("noise.png", "gradient.png");
        let started = Arc::new(Mutex::new(vec![]));
        let (first, path) = (started.clone(), env.out(MANIFEST_NAME));
        env.edit = Arc::new(move |source, output, compiled| {
            *first.lock().unwrap() = fs::read(&path).unwrap();
            edit_to(source, output, compiled)
        });
        let keep = answered(env.everything(), OriginalsChoice::Keep);
        env.apply(&keep);
        let files = env.outputs();
        fs::write(env.out(MANIFEST_NAME), &*started.lock().unwrap()).unwrap();
        env.apply(&keep);
        assert_eq!(env.outputs(), files);
        assert_eq!(env.manifest().pending, []);
    }

    #[test]
    fn leaves_alone_a_file_put_in_the_place_of_one_never_written() {
        let env = env();
        env.apply(&include(env.everything(), &["scene.jpg"]));
        let mut manifest = env.manifest();
        manifest.pending =
            vec![Pending { source: "tones.webp".into(), output: "tones.jpg".into() }];
        fs::write(env.out(MANIFEST_NAME), manifest.to_json()).unwrap();
        fs::copy(source("scene.jpg"), env.out("tones.jpg")).unwrap();
        env.apply_all();
        assert_eq!(fs::read(env.out("tones.jpg")).unwrap(), fs::read(source("scene.jpg")).unwrap());
        assert!(env.entries().contains(&"tones.webp > tones-2.jpg".into()));
    }

    #[test]
    fn cleans_its_own_leftovers_of_an_interrupted_run_and_no_other_tmp() {
        let env = env();
        env.apply(&include(env.everything(), &["scene.jpg"]));
        let mut manifest = env.manifest();
        manifest.pending =
            vec![Pending { source: "gradient.png".into(), output: "gradient.jpg".into() }];
        fs::write(env.out(MANIFEST_NAME), manifest.to_json()).unwrap();
        for name in ["scene.jpg.tmp", "gradient.jpg.tmp", ".lume.json.tmp"] {
            fs::write(env.out(name), "half written").unwrap();
        }
        fs::write(env.out("report.docx.tmp"), "of another program").unwrap();
        // Open in that program: it does not stop the run either.
        let locked = lock(&env.out("report.docx.tmp"));
        env.apply(&include(env.everything(), &["scene.jpg"]));
        assert_eq!(env.outputs(), [".lume.json", "report.docx.tmp", "scene.jpg"]);
        drop(locked);
        assert_eq!(fs::read(env.out("report.docx.tmp")).unwrap(), b"of another program");
    }

    #[test]
    fn asks_to_try_again_when_the_output_folder_cannot_be_read_now() {
        let env = env();
        env.apply_all();
        let request = env.everything();
        let locked = lock(&env.out(MANIFEST_NAME));
        let error = env.refused(&request).unwrap_err();
        assert_eq!(error.code, "output-unreadable");
        assert!(error.message.contains("dark-aesthetic"), "{error:?}");
        drop(locked);
        assert_eq!(counts(&env.apply(&request).2), [0, 0, 3, 0, 0]);

        // The same for a photo written by a run that was killed: it is not a stranger's file.
        let mut manifest = env.manifest();
        manifest.entries.retain(|e| e.source != "scene.jpg");
        manifest.pending = vec![Pending { source: "scene.jpg".into(), output: "scene.jpg".into() }];
        fs::write(env.out(MANIFEST_NAME), manifest.to_json()).unwrap();
        let locked = lock(&env.out("scene.jpg"));
        assert_eq!(env.refused(&request).unwrap_err().code, "output-unreadable");
        drop(locked);
        assert_eq!(counts(&env.apply(&request).2), [1, 0, 2, 0, 0]);
        assert_eq!(env.outputs().len(), 4);

        // What is there and is not a manifest is still the folder of someone else.
        fs::write(env.out(MANIFEST_NAME), [0xff, 0xfe, 0x00]).unwrap();
        assert!(matches!(env.refused(&request).unwrap(), JobStart::OutputTaken { .. }));
    }

    #[test]
    fn finds_a_new_folder_for_a_preset_made_again_under_the_same_name() {
        let mut env = env();
        let made_again = |amount| Preset {
            operations: vec![Operation::Saturation { amount }],
            ..built_in()[0].clone()
        };
        let suggested = |env: &Env| match env.refused(&env.everything()).unwrap() {
            JobStart::PresetChanged { previous_versions, new_folder_name, .. } => {
                assert_eq!(previous_versions, [1]);
                new_folder_name
            }
            other => panic!("{other:?}"),
        };
        let apart = |env: &Env| {
            let choice = Some(JobChoice::NewFolder);
            env.apply(&JobRequest { choice, ..env.everything() }).2
        };
        env.apply_all();
        for (amount, name) in [(0.5, "dark-aesthetic-v1"), (0.6, "dark-aesthetic-v1-2")] {
            env.preset = made_again(amount);
            assert_eq!(suggested(&env), name);
            let summary = apart(&env);
            assert_eq!((summary.output_name.as_str(), summary.rendered), (name, 3));
            // The same folder from then on.
            assert_eq!(suggested(&env), name);
            assert_eq!(counts(&apart(&env)), [0, 0, 3, 0, 0]);
        }
        // Nor a folder that is not of Lume.
        env.preset = made_again(0.7);
        fs::create_dir(env.dir.path().join("dark-aesthetic-v1-3")).unwrap();
        assert_eq!(suggested(&env), "dark-aesthetic-v1-4");
    }

    #[test]
    fn says_how_many_edits_of_another_version_a_partial_run_leaves() {
        let env = env();
        env.apply_all();
        let mut manifest = env.manifest();
        manifest.entries.iter_mut().for_each(|e| e.preset_version = 99);
        fs::write(env.out(MANIFEST_NAME), manifest.to_json()).unwrap();
        let some = include(env.everything(), &["scene.jpg"]);
        let left_out = |request: &JobRequest| match env.refused(request).unwrap() {
            JobStart::PresetChanged { left_out, .. } => left_out,
            other => panic!("{other:?}"),
        };
        assert_eq!((left_out(&some), left_out(&env.everything())), (2, 0));
        // Gone from the output folder: there is nothing left of it.
        fs::remove_file(env.out("tones.jpg")).unwrap();
        assert_eq!(left_out(&some), 1);
        let redo = JobRequest { choice: Some(JobChoice::RedoAll), ..some };
        assert_eq!(counts(&env.apply(&redo).2), [1, 0, 0, 0, 0]);
        assert_eq!(env.manifest().entries.iter().filter(|e| e.preset_version == 99).count(), 2);
    }

    #[test]
    fn reports_photos_that_fail_and_keeps_going() {
        let env = env();
        fs::write(env.dir.path().join("broken.jpg"), "not a jpeg").unwrap();
        let summary = env.apply_all();
        assert_eq!(counts(&summary), [3, 0, 0, 1, 0]);
        let message = "Formato não suportado ou arquivo corrompido.".into();
        assert_eq!(summary.failed, [JobFailure { name: "broken.jpg".into(), message }]);
        assert!(!env.outputs().contains(&"broken.jpg".into()));
        assert_eq!(env.entries().len(), 3);
    }

    #[test]
    fn accounts_for_every_photo_asked_for_even_the_ones_it_could_not_read() {
        let env = env();
        let names = ["gradient.png", "scene.jpg", "tones.webp", "gone.jpg"];
        let request = include(env.everything(), &names);
        let locked = lock(&env.dir.path().join("scene.jpg"));
        set_cloud_only(&env.dir.path().join("tones.webp"), true);
        let summary = env.apply(&request).2;
        assert_eq!(counts(&summary), [1, 0, 0, 3, 0]);
        let failed =
            |name: &str, message: &str| JobFailure { name: name.into(), message: message.into() };
        let scene = failed("scene.jpg", UNREADABLE);
        let tones = failed("tones.webp", CLOUD);
        assert_eq!(summary.failed, [scene, tones, failed("gone.jpg", GONE)]);

        set_cloud_only(&env.dir.path().join("tones.webp"), false);

        // None at all: nothing runs.
        let alone = include(env.everything(), &["scene.jpg"]);
        assert_eq!(env.refused(&alone).unwrap_err().code, "nothing-readable");
        drop(locked);
        assert_eq!(counts(&env.apply(&request).2), [2, 0, 1, 1, 0]);
    }

    #[test]
    fn says_that_a_photo_is_in_use_not_that_it_is_broken() {
        let mut env = env();
        // Locked after the folder was read.
        let locked = Mutex::new(None);
        env.edit = Arc::new(move |source, output, compiled| {
            if source.ends_with("scene.jpg") {
                *locked.lock().unwrap() = Some(lock(source));
            }
            edit_to(source, output, compiled)
        });
        let summary = env.apply_all();
        assert_eq!(counts(&summary), [2, 0, 0, 1, 0]);
        let message = "A foto está em uso por outro programa.".into();
        assert_eq!(summary.failed, [JobFailure { name: "scene.jpg".into(), message }]);
    }

    #[test]
    fn edits_photos_in_a_folder_with_a_very_long_path() {
        let env = env();
        let folder = env.dir.path().join("a".repeat(150)).join("b".repeat(150));
        fs::create_dir_all(&folder).unwrap();
        let photo = folder.join("scene.jpg");
        fs::copy(source("scene.jpg"), &photo).unwrap();
        assert!(facts(&photo).dhash.is_some());
        let output = folder.join("out.jpg");
        edit_to(&photo, &output, &Compiled::new(&env.preset, None)).unwrap();
        assert_eq!(facts(&output).lume_mark.as_deref(), Some("lume:dark-aesthetic@v1"));
    }

    #[test]
    fn says_why_a_photo_failed() {
        let io = |code| EditError::Io(io::Error::from_raw_os_error(code)).describe();
        // ERROR_DISK_FULL, ERROR_ACCESS_DENIED and ERROR_SHARING_VIOLATION.
        assert_eq!([io(112), io(5), io(32)], ["Sem espaço em disco.", USED, USED]);
        assert_eq!(io(1), "Não foi possível editar esta foto.");
        let read = |code| describe_read(&io::Error::from_raw_os_error(code));
        // ERROR_FILE_NOT_FOUND and ERROR_ACCESS_DENIED.
        assert_eq!(
            [read(2), read(5)],
            ["A foto não está mais na pasta.", "Sem permissão para ler esta foto."]
        );
    }

    #[test]
    fn says_why_the_output_folder_cannot_be_written() {
        // ERROR_ACCESS_DENIED, ERROR_WRITE_PROTECT and ERROR_DISK_FULL.
        for (code, reason) in [(5, USED), (19, "protegido"), (112, "Sem espaço")] {
            let error = output_failed(io::Error::from_raw_os_error(code));
            assert_eq!(error.code, "output-failed");
            assert!(error.message.contains(reason), "{error:?}");
        }
        assert_eq!(output_failed(io::Error::other(r"C:\Users")).code, "internal");

        let env = env();
        env.apply(&include(env.everything(), &["scene.jpg"]));
        fs::write(env.out("scene.jpg.tmp"), "left over").unwrap();
        let _locked = lock(&env.out("scene.jpg.tmp"));
        assert_eq!(env.refused(&env.everything()).unwrap_err().code, "output-failed");
        assert_eq!(env.jobs.current(env.dir.path()), None);
    }

    #[test]
    fn rejects_empty_selections_and_bad_folder_names() {
        let env = env();
        let code = |request: &JobRequest| env.refused(request).unwrap_err().code;
        assert_eq!(code(&include(env.everything(), &[])), "nothing-selected");
        for name in ["../fora", "", "C:\\x"] {
            let request = JobRequest { output_name: Some(name.into()), ..env.everything() };
            assert_eq!(code(&request), "invalid-output-name");
        }
        assert_eq!(names(env.dir.path()).len(), 3);
    }

    #[test]
    fn applies_presets_of_the_person_with_their_own_mark_and_folder() {
        let mut env = env();
        env.preset = Preset {
            id: "noite-azul".into(),
            version: 3,
            name: "Noite azul".into(),
            description: String::new(),
            cube: None,
            operations: vec![Operation::Saturation { amount: 0.5 }],
            vignette: None,
        };
        let summary = env.apply(&include(env.everything(), &["scene.jpg"])).2;
        assert_eq!((summary.rendered, summary.output_name.as_str()), (1, "noite-azul"));
        let photo = env.dir.path().join("noite-azul").join("scene.jpg");
        assert_eq!(facts(&photo).lume_mark.as_deref(), Some("lume:noite-azul@v3"));
    }

    #[test]
    fn answers_in_the_shape_the_page_reads() {
        let json = |start| serde_json::to_value::<JobStart>(start).unwrap().to_string();
        let started =
            JobStart::Started { job_id: "x".into(), output_name: "y".into(), total: 2, skipped: 1 };
        assert_eq!(
            json(started),
            r#"{"jobId":"x","kind":"started","outputName":"y","skipped":1,"total":2}"#
        );
        let changed = JobStart::PresetChanged {
            previous_versions: vec![1],
            new_folder_name: "z".into(),
            left_out: 2,
        };
        assert_eq!(
            json(changed),
            r#"{"kind":"preset-changed","leftOut":2,"newFolderName":"z","previousVersions":[1]}"#
        );
        let originals = JobStart::OriginalsChanged { outputs: vec!["a.jpg".into()] };
        assert_eq!(json(originals), r#"{"kind":"originals-changed","outputs":["a.jpg"]}"#);
    }
}

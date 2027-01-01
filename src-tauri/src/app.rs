//! The state of the app and what the commands do with it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::ipc::Channel;

use crate::closing::Closing;
use crate::error::{AppError, AppResult};
use crate::folders::{FolderAccess, folder_name};
use crate::jobs::{
    JobEvent, JobProgress, JobRequest, JobStart, JobSummary, Jobs, RunningJob, Setup, edit_to,
};
use crate::launch::folder_for_launch;
use crate::naming::validate_folder_name;
use crate::preset_store::PresetStore;
use crate::previews::{ImageRequest, Previews};
use crate::scan::{Scan, ScannedPhoto, Scanner, worker_count};
use crate::settings::SettingsStore;
use crate::vips::free_memory;
use crate::watcher::FolderWatcher;

/// How long the folder must be quiet before it is read again.
const WATCH_QUIET: Duration = Duration::from_millis(400);

#[derive(Debug, Clone, Serialize)]
pub struct FolderView {
    pub path: PathBuf,
    pub name: String,
    pub photos: Vec<ScannedPhoto>,
    /// Names of the photos that could not be opened, left out of `photos`.
    pub unreadable: Vec<String>,
    /// The run in progress in this folder, if any.
    pub job: Option<RunningJob>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RecentFolder {
    pub path: String,
    pub name: String,
}

/// What the app tells the page without being asked (`LumeEvents` in `src/shared/ipc.ts`).
#[derive(Clone, Serialize)]
#[serde(tag = "event", content = "payload")]
pub enum Event {
    #[serde(rename = "job:progress")]
    JobProgress(JobProgress),
    #[serde(rename = "job:done")]
    JobDone(JobSummary),
    /// The open folder changed on disk: photos added, removed or replaced.
    #[serde(rename = "folder:changed")]
    FolderChanged(FolderView),
    /// Another launch asked for a folder (null: the path is not one): the page calls
    /// `folder_launch` to open it.
    #[serde(rename = "folder:launch-requested")]
    LaunchRequested { folder: Option<PathBuf> },
    /// The person asked to close the window and something would be lost: the page asks them, says
    /// so with `window_close_asked`, and closes with `window_close`.
    #[serde(rename = "window:close-requested")]
    CloseRequested { applying: bool },
}

pub struct Lume {
    settings: SettingsStore,
    access: FolderAccess,
    scanner: Scanner,
    pub presets: PresetStore,
    previews: Previews,
    jobs: Arc<Jobs>,
    /// Content hash -> path of the photos in the folders opened in this session.
    photos: Mutex<HashMap<String, PathBuf>>,
    /// The folder on the screen.
    watcher: Mutex<Option<FolderWatcher>>,
    /// Folder from the command line, waiting for the page to ask for it.
    launch: Mutex<Option<PathBuf>>,
    page: Mutex<Option<Channel<Event>>>,
    closing: Mutex<Closing>,
}

impl Lume {
    pub fn new(data: &Path, launch: Option<PathBuf>) -> Self {
        Self {
            settings: SettingsStore::open(data),
            access: FolderAccess::default(),
            scanner: Scanner::default(),
            presets: PresetStore::new(data.join("presets")),
            previews: Previews::new(data.join("cache")),
            jobs: Arc::default(),
            photos: Mutex::default(),
            watcher: Mutex::default(),
            launch: Mutex::new(launch),
            page: Mutex::default(),
            closing: Mutex::default(),
        }
    }

    /// From now on this page gets the events.
    pub fn subscribe(&self, page: Channel<Event>) {
        *self.page.lock().unwrap() = Some(page);
        // A page that just loaded has nothing to lose.
        *self.closing.lock().unwrap() = Closing::default();
    }

    /// The preset editor has, or no longer has, changes that were not saved.
    pub fn set_unsaved(&self, unsaved: bool) {
        self.closing.lock().unwrap().unsaved = unsaved;
    }

    /// The person asked to close the window. False: it stays, and the page asks them about it.
    pub fn request_close(&self) -> bool {
        let applying = self.jobs.any_running();
        let close = self.closing.lock().unwrap().request(applying, Instant::now());
        if !close {
            self.emit(Event::CloseRequested { applying });
        }
        close
    }

    /// The page is showing the question.
    pub fn close_asked(&self) {
        self.closing.lock().unwrap().asked();
    }

    fn emit(&self, event: Event) {
        if let Some(page) = &*self.page.lock().unwrap()
            && let Err(e) = page.send(event)
        {
            eprintln!("[events] {e}");
        }
    }

    fn view(&self, folder: &Path) -> AppResult<FolderView> {
        let Scan { photos, unreadable } = self.scanner.scan(folder)?;
        let paths = photos.iter().map(|p| (p.hash.clone(), folder.join(&p.name)));
        self.photos.lock().unwrap().extend(paths);
        let job = self.jobs.current(folder);
        let name = folder_name(folder);
        Ok(FolderView { path: folder.to_owned(), name, photos, unreadable, job })
    }

    fn watch(self: &Arc<Self>, folder: &Path) {
        let mut watcher = self.watcher.lock().unwrap();
        if watcher.as_ref().is_some_and(|w| w.folder() == folder) {
            return;
        }
        let (app, changed) = (Arc::downgrade(self), folder.to_owned());
        let on_change = move || {
            let Some(app) = app.upgrade() else { return };
            match app.view(&changed) {
                Ok(view) => app.emit(Event::FolderChanged(view)),
                Err(e) => eprintln!("[watch] rescan failed: {e:?}"),
            }
        };
        // Without it (network drive, for one) the folder opens, just without live updates.
        *watcher = FolderWatcher::start(folder, WATCH_QUIET, on_change)
            .inspect_err(|e| eprintln!("[watch] cannot watch: {e}"))
            .ok();
    }

    fn show(self: &Arc<Self>, folder: &Path) -> AppResult<FolderView> {
        // Before reading it, so nothing that changes meanwhile is missed.
        self.watch(folder);
        let view = self.view(folder)?;
        // The photos are read: a list that cannot be saved now does not keep them from opening.
        if let Err(e) = self.settings.add_recent(&folder.to_string_lossy()) {
            eprintln!("[settings] cannot save the recent folders: {e}");
        }
        Ok(view)
    }

    /// A folder the person just chose in the system dialog.
    pub fn open_picked(self: &Arc<Self>, folder: &Path) -> AppResult<FolderView> {
        let folder = self.access.allow(folder);
        self.open(&folder.to_string_lossy())
    }

    /// A folder chosen before (recent list or this session).
    pub fn open(self: &Arc<Self>, path: &str) -> AppResult<FolderView> {
        self.show(&self.access.authorize(&self.settings, path)?)
    }

    /// The folder the app was launched with, once.
    pub fn open_launched(self: &Arc<Self>) -> AppResult<Option<FolderView>> {
        let Some(path) = self.launch.lock().unwrap().take() else { return Ok(None) };
        let Some(folder) = folder_for_launch(&path) else {
            let message = format!("“{}” não é uma pasta nem uma foto.", path.display());
            return Err(AppError::new("launch-not-folder", message));
        };
        self.show(&self.access.allow(&folder)).map(Some)
    }

    pub fn request_launch(&self, path: PathBuf) {
        let folder = folder_for_launch(&path);
        *self.launch.lock().unwrap() = Some(path);
        self.emit(Event::LaunchRequested { folder });
    }

    /// The screen went back to the start: stops watching.
    pub fn close(&self) {
        self.watcher.lock().unwrap().take();
    }

    pub fn recent(&self) -> Vec<RecentFolder> {
        let named = |path: String| RecentFolder { name: folder_name(Path::new(&path)), path };
        self.settings.recent().into_iter().map(named).collect()
    }

    pub fn forget(&self, path: &str) -> AppResult<Vec<RecentFolder>> {
        self.settings.remove_recent(path)?;
        Ok(self.recent())
    }

    /// The folder (or an output folder inside it) to show in the file manager.
    pub fn folder_to_reveal(&self, path: &str, subfolder: Option<&str>) -> AppResult<PathBuf> {
        let folder = self.access.authorize(&self.settings, path)?;
        let Some(subfolder) = subfolder else { return Ok(folder) };
        validate_folder_name(subfolder)
            .map_err(|_| AppError::new("invalid-output-name", "Pasta inválida."))?;
        let folder = folder.join(subfolder);
        // Never a file: the system would run it.
        if folder.is_dir() { Ok(folder) } else { Err(reveal_failed()) }
    }

    /// Bytes of the previews on disk.
    pub fn previews_usage(&self) -> AppResult<u64> {
        Ok(self.previews.usage()?)
    }

    /// Removes the previews, and only them. Gives the bytes left.
    pub fn clear_previews(&self) -> AppResult<u64> {
        Ok(self.previews.clear()?)
    }

    pub fn start_job(self: &Arc<Self>, request: &JobRequest) -> AppResult<JobStart> {
        let folder = self.access.authorize(&self.settings, &request.folder)?;
        let preset = self.presets.find(&request.preset_id)?;
        let setup = Setup {
            preset: &preset,
            compiled: self.presets.compile(&preset)?,
            edit: Arc::new(edit_to),
            threads: worker_count(),
            memory: free_memory(),
        };
        let app = self.clone();
        self.jobs.start(
            &folder,
            request,
            setup,
            || self.scanner.scan(&folder),
            move |event| {
                app.emit(match event {
                    JobEvent::Progress(progress) => Event::JobProgress(progress),
                    JobEvent::Done(summary) => Event::JobDone(summary),
                });
            },
        )
    }

    pub fn cancel_job(&self, id: &str) -> bool {
        self.jobs.cancel(id)
    }

    /// The app is closing: finished photos are already in the manifest; a half-written one is
    /// only a `.tmp`, removed on the next run.
    pub fn cancel_jobs(&self) {
        self.jobs.cancel_all();
    }

    /// The JPEG for an address of the `lume` scheme, or the HTTP status of the failure.
    pub fn image(&self, address: &str) -> Result<Vec<u8>, u16> {
        const NOT_FOUND: u16 = 404;
        const UNREADABLE: u16 = 422;
        let request = ImageRequest::parse(address).ok_or(NOT_FOUND)?;
        let hash = request.hash();
        let photo = self.photos.lock().unwrap().get(hash).cloned().ok_or(NOT_FOUND)?;
        let image = match &request {
            ImageRequest::Thumb { .. } => self.previews.thumb(hash, &photo),
            ImageRequest::Before { .. } => self.previews.before(hash, &photo),
            ImageRequest::After { preset, .. } => {
                let preset = self.presets.find(preset).map_err(|_| NOT_FOUND)?;
                let compiled = self.presets.compile(&preset).map_err(|_| UNREADABLE)?;
                self.previews.after(hash, &photo, &preset, &compiled)
            }
        };
        image.map_err(|e| {
            eprintln!("[images] {e}");
            UNREADABLE
        })
    }
}

pub fn reveal_failed() -> AppError {
    AppError::new("reveal-failed", "Não foi possível abrir a pasta.")
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::mpsc::{Receiver, channel};

    use serde_json::{Value, json};
    use tauri::ipc::InvokeResponseBody;

    use super::*;
    use crate::files::test_support::{lock, source};

    const LONG: Duration = Duration::from_secs(20);

    struct Env {
        dir: tempfile::TempDir,
        app: Arc<Lume>,
        events: Receiver<Value>,
    }

    impl Env {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            fs::create_dir(dir.path().join("fotos")).unwrap();
            fs::copy(source("scene.jpg"), dir.path().join("fotos").join("a.jpg")).unwrap();
            let app = Arc::new(Lume::new(&dir.path().join("profile"), None));
            let (tx, events) = channel();
            app.subscribe(Channel::new(move |body| {
                if let InvokeResponseBody::Json(text) = body {
                    let _ = tx.send(serde_json::from_str(&text).unwrap());
                }
                Ok(())
            }));
            Self { dir, app, events }
        }

        fn folder(&self) -> PathBuf {
            self.dir.path().join("fotos")
        }

        fn path(&self) -> String {
            self.folder().to_str().unwrap().into()
        }

        fn event(&self, name: &str) -> Value {
            loop {
                let event = self.events.recv_timeout(LONG).unwrap();
                if event["event"] == name {
                    return event["payload"].clone();
                }
            }
        }
    }

    #[test]
    fn opens_only_folders_the_person_chose_and_remembers_them() {
        let env = Env::new();
        assert_eq!(env.app.open(&env.path()).unwrap_err().code, "forbidden-folder");
        let view = env.app.open_picked(&env.folder()).unwrap();
        assert_eq!((view.name.as_str(), view.photos.len()), ("fotos", 1));
        assert_eq!(env.app.recent(), [RecentFolder { path: env.path(), name: "fotos".into() }]);
        assert!(env.app.open(&env.path()).is_ok());
        assert_eq!(env.app.forget(&env.path()).unwrap(), []);
    }

    #[test]
    fn opens_the_folder_even_if_the_recent_list_cannot_be_saved() {
        let env = Env::new();
        env.app.open_picked(&env.folder()).unwrap();
        let _locked = lock(&env.dir.path().join("profile").join("settings.json"));
        let other = env.dir.path().join("outra");
        fs::create_dir(&other).unwrap();
        assert_eq!(env.app.open_picked(&other).unwrap().name, "outra");
        // For this session, at least.
        assert_eq!(env.app.recent()[0].name, "outra");
    }

    #[test]
    fn opens_the_folder_of_the_launch_once() {
        let env = Env::new();
        assert!(env.app.open_launched().unwrap().is_none());
        env.app.request_launch(env.folder().join("a.jpg"));
        assert_eq!(env.event("folder:launch-requested"), json!({ "folder": env.path() }));
        assert_eq!(env.app.open_launched().unwrap().unwrap().path, env.folder());
        assert!(env.app.open_launched().unwrap().is_none());
        env.app.request_launch(env.folder().join("gone"));
        assert_eq!(env.event("folder:launch-requested"), json!({ "folder": null }));
        let error = env.app.open_launched().unwrap_err();
        assert_eq!(error.code, "launch-not-folder");
        assert!(error.message.contains("gone"));
    }

    #[test]
    fn tells_the_page_when_the_open_folder_changes_until_it_closes() {
        let env = Env::new();
        env.app.open_picked(&env.folder()).unwrap();
        fs::copy(source("noise.png"), env.folder().join("b.png")).unwrap();
        let view = env.event("folder:changed");
        assert_eq!(view["photos"].as_array().unwrap().len(), 2);
        env.app.close();
        fs::remove_file(env.folder().join("b.png")).unwrap();
        assert!(env.events.recv_timeout(Duration::from_millis(900)).is_err());
    }

    fn request(env: &Env, preset: &str) -> JobRequest {
        let folder = env.path();
        let json = json!({ "folder": folder, "presetId": preset, "include": ["a.jpg"] });
        serde_json::from_value(json).unwrap()
    }

    #[test]
    fn runs_a_preset_in_a_folder_the_person_chose() {
        let env = Env::new();
        let dark = request(&env, "dark-aesthetic");
        assert_eq!(env.app.start_job(&dark).unwrap_err().code, "forbidden-folder");
        env.app.open_picked(&env.folder()).unwrap();
        let unknown = env.app.start_job(&request(&env, "nope")).unwrap_err();
        assert_eq!(unknown.code, "unknown-preset");
        env.app.start_job(&dark).unwrap();
        assert_eq!(env.event("job:progress")["current"], "a.jpg");
        let summary = env.event("job:done");
        assert_eq!((&summary["rendered"], &summary["folder"]), (&json!(1), &json!(env.path())));
        assert!(env.folder().join("dark-aesthetic").join("a.jpg").exists());
    }

    #[test]
    fn asks_before_the_window_closes_only_when_something_would_be_lost() {
        let env = Env::new();
        assert!(env.app.request_close());
        env.app.set_unsaved(true);
        assert!(!env.app.request_close());
        assert_eq!(env.event("window:close-requested"), json!({ "applying": false }));
        env.app.set_unsaved(false);
        assert!(env.app.request_close());

        let running = env.app.jobs.reserve(&env.folder()).unwrap();
        assert!(!env.app.request_close());
        assert_eq!(env.event("window:close-requested"), json!({ "applying": true }));
        drop(running);
        assert!(env.app.request_close());
    }

    #[test]
    fn serves_images_of_opened_photos_by_hash() {
        let env = Env::new();
        let hash = crate::files::hash_file(&source("scene.jpg")).unwrap();
        let image = |path: String| env.app.image(&path);
        assert_eq!(image(format!("/thumb/{hash}")), Err(404));
        env.app.open_picked(&env.folder()).unwrap();
        for kind in ["thumb", "before"] {
            assert!(image(format!("/{kind}/{hash}")).unwrap().starts_with(&[0xff, 0xd8]));
        }
        assert!(image(format!("/after/{hash}/film-warm")).is_ok());
        assert_eq!(image(format!("/after/{hash}/nope")), Err(404));
        assert_eq!(image("/thumb/../../settings.json".into()), Err(404));

        fs::write(env.folder().join("broken.jpg"), "x").unwrap();
        env.app.open(&env.path()).unwrap();
        assert_eq!(image(format!("/thumb/{}", crate::files::sha256(b"x"))), Err(422));
    }

    #[test]
    fn clears_the_previews_and_nothing_else_of_the_profile() {
        let env = Env::new();
        env.app.open_picked(&env.folder()).unwrap();
        let hash = crate::files::hash_file(&source("scene.jpg")).unwrap();
        env.app.image(&format!("/thumb/{hash}")).unwrap();
        let profile = env.dir.path().join("profile");
        fs::create_dir_all(profile.join("presets")).unwrap();
        fs::write(profile.join("presets").join("mine.json"), "{}").unwrap();
        assert!(env.app.previews_usage().unwrap() > 0);
        assert_eq!(env.app.clear_previews().unwrap(), 0);
        assert_eq!(fs::read_dir(profile.join("cache")).unwrap().count(), 0);
        assert!(profile.join("presets").join("mine.json").exists());
        assert!(profile.join("settings.json").exists());
        assert!(env.folder().join("a.jpg").exists());
        assert!(env.app.image(&format!("/thumb/{hash}")).is_ok());
    }

    #[test]
    fn reveals_only_folders_inside_the_chosen_one() {
        let env = Env::new();
        let reveal = |sub| env.app.folder_to_reveal(&env.path(), sub);
        assert_eq!(reveal(None).unwrap_err().code, "forbidden-folder");
        env.app.open_picked(&env.folder()).unwrap();
        assert_eq!(reveal(None).unwrap(), env.folder());
        assert_eq!(reveal(Some("..")).unwrap_err().code, "invalid-output-name");
        assert_eq!(reveal(Some("a.jpg")).unwrap_err().code, "reveal-failed");
        fs::create_dir(env.folder().join("dark-aesthetic")).unwrap();
        assert_eq!(reveal(Some("dark-aesthetic")).unwrap(), env.folder().join("dark-aesthetic"));
    }
}

import type { GalleryPhoto, ScannedPhoto } from './gallery'
import type { JobProgress, JobRequest, JobStartResult, JobSummary, RunningJob } from './jobs'
import type { Preset, PresetDraft } from './presets/schema'

/**
 * What the page and the app say to each other. The commands are in
 * `src-tauri/src/commands.rs`, which validates the input.
 */

/** A preset as the interface sees it: its full definition and whether it ships with the app. */
export type PresetInfo = Preset & { builtIn: boolean }

/** A folder as the app reads it. */
export type ScannedFolder = {
  path: string
  name: string
  photos: ScannedPhoto[]
  /** Names of the photos that could not be opened (in use, no permission), left out of `photos`. */
  unreadable: string[]
  /** Names of the photos whose content is only in the cloud: reading them would download them. */
  cloudOnly: string[]
  /** The run in progress in this folder, if any. */
  job: RunningJob | null
}

/** How far the app is in the folder being opened. */
export type FolderReading = { name: string; done: number; total: number }

/** A folder ready to show: photos in order, duplicates and similar ones marked. */
export type FolderView = Omit<ScannedFolder, 'photos'> & { photos: GalleryPhoto[] }

export type RecentFolder = { path: string; name: string }

type Command<Input, Output> = { input: Input; output: Output }

export type LumeCommands = {
  /** Whether closing the window now would lose changes of the preset editor. */
  window_unsaved: Command<{ unsaved: boolean }, void>
  /** The question about closing is on the screen. Without this, the next try closes the window. */
  window_close_asked: Command<undefined, void>
  /** Closes the window without asking again. */
  window_close: Command<undefined, void>
  presets_list: Command<undefined, PresetInfo[]>
  /** Creates (no id) or updates one of the user's presets. */
  presets_save: Command<PresetDraft, PresetInfo>
  presets_delete: Command<{ id: string }, void>
  /** Opens the file dialog for a .cube LUT and creates a preset from it. Null if canceled. */
  presets_import_cube: Command<undefined, PresetInfo | null>
  /** The LUT of an imported cube, for the live preview (`parseCube`). */
  presets_cube: Command<{ sha256: string }, ArrayBuffer>
  /** Opens the system folder dialog and scans the chosen folder. Null if canceled. */
  folder_pick: Command<undefined, ScannedFolder | null>
  /** Scans a folder picked before (recent list or this session). */
  folder_open: Command<{ path: string }, ScannedFolder>
  folder_recent: Command<undefined, RecentFolder[]>
  folder_forget: Command<{ path: string }, RecentFolder[]>
  /** Shows the folder (or an output folder inside it) in the system file manager. */
  folder_reveal: Command<{ path: string; subfolder?: string }, void>
  /**
   * The folder the app was launched with ("Abrir no Lume", `lume <pasta>`), once.
   * Null when there is none.
   */
  folder_launch: Command<undefined, ScannedFolder | null>
  /** Gives up on the folder being opened, if any: that command fails with `open-canceled`. */
  folder_cancel: Command<undefined, void>
  /** Stops watching the open folder (the screen went back to the start). */
  folder_close: Command<undefined, void>
  /** Bytes the thumbnails and previews take on disk. */
  previews_usage: Command<undefined, number>
  /** Removes them; they are made again when needed. Gives the bytes left. */
  previews_clear: Command<undefined, number>
  job_start: Command<JobRequest, JobStartResult>
  job_cancel: Command<{ jobId: string }, boolean>
}

/** What the app tells the page without being asked (`Event` in `src-tauri/src/app.rs`). */
export type LumeEvents = {
  'job:progress': JobProgress
  'job:done': JobSummary
  /** From time to time, while a folder takes long to open. */
  'folder:reading': FolderReading
  /** It was read, or the person canceled it. */
  'folder:read': { canceled: boolean }
  /** The open folder changed on disk: photos added, removed or replaced. */
  'folder:changed': ScannedFolder
  /** Another launch asked for a folder (null: not a folder): call folder_launch to open it. */
  'folder:launch-requested': { folder: string | null }
  /** The person asked to close the window and something would be lost: ask them. */
  'window:close-requested': { applying: boolean }
}

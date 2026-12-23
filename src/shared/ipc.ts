import { z } from 'zod'
import type { GalleryPhoto } from './gallery'
import type { JobProgress, JobStartResult, JobSummary, RunningJob } from './jobs'
import type { CubeLut } from './cube'
import { presetDraftSchema, presetIdSchema, type Preset } from './presets/schema'

/**
 * Typed IPC contract between the renderer and the main process.
 *
 * Every channel declares the schema of its input (validated in the main
 * process with `safeParse`) and the type of its output. The preload only
 * forwards calls on the channels listed here.
 */

export type AppInfo = {
  version: string
  platform: NodeJS.Platform
}

/** A preset as the interface sees it: its full definition and whether it ships with the app. */
export type PresetInfo = Preset & { builtIn: boolean }

export type FolderView = {
  path: string
  name: string
  photos: GalleryPhoto[]
  /** The run in progress in this folder, if any. */
  job: RunningJob | null
}

export type RecentFolder = { path: string; name: string }

const folderPath = z.string().min(1).max(4096)
const fileName = z.string().min(1).max(255)

export const folderInputSchema = z.object({ path: folderPath })

export const revealInputSchema = z.object({
  path: folderPath,
  /** Output folder inside `path` to show instead of `path` itself. */
  subfolder: fileName.optional()
})

export const jobRequestSchema = z.object({
  folder: folderPath,
  presetId: z.string().min(1).max(48),
  include: z.array(fileName).max(20_000),
  choice: z.enum(['redo-all', 'new-folder']).optional(),
  outputName: z.string().max(255).optional()
})

export const presetDeleteSchema = z.object({ id: presetIdSchema })
export const cubeDataSchema = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) })

export const jobCancelSchema = z.object({ jobId: z.string().uuid() })

const none = z.undefined()

export const ipcContract = {
  'app:info': { input: none, output: {} as AppInfo },
  'presets:list': { input: none, output: {} as PresetInfo[] },
  /** Creates (no id) or updates one of the user's presets. */
  'presets:save': { input: presetDraftSchema, output: {} as PresetInfo },
  'presets:delete': { input: presetDeleteSchema, output: undefined as void },
  /** Opens the file dialog for a .cube LUT and creates a preset from it. Null if canceled. */
  'presets:import-cube': { input: none, output: {} as PresetInfo | null },
  /** The LUT of an imported cube, for the live preview. */
  'presets:cube': { input: cubeDataSchema, output: {} as CubeLut },
  /** Opens the system folder dialog and scans the chosen folder. Null if canceled. */
  'folder:pick': { input: none, output: {} as FolderView | null },
  /** Scans a folder picked before (recent list or this session). */
  'folder:open': { input: folderInputSchema, output: {} as FolderView },
  'folder:recent': { input: none, output: {} as RecentFolder[] },
  'folder:forget': { input: folderInputSchema, output: {} as RecentFolder[] },
  /** Shows the folder (or an output folder inside it) in the system file manager. */
  'folder:reveal': { input: revealInputSchema, output: undefined as void },
  /**
   * The folder the app was launched with ("Abrir no Lume", `lume <pasta>`), once.
   * Null when there is none.
   */
  'folder:launch': { input: none, output: {} as FolderView | null },
  /** Stops watching the open folder (the screen went back to the start). */
  'folder:close': { input: none, output: undefined as void },
  'job:start': { input: jobRequestSchema, output: {} as JobStartResult },
  'job:cancel': { input: jobCancelSchema, output: {} as boolean }
} as const

export type IpcContract = typeof ipcContract
export type IpcChannel = keyof IpcContract
export type IpcInput<C extends IpcChannel> = z.input<IpcContract[C]['input']>
export type IpcOutput<C extends IpcChannel> = IpcContract[C]['output']

export const ipcChannels = Object.keys(ipcContract) as IpcChannel[]

/** Events pushed from the main process to the renderer. */
export type IpcEvents = {
  'job:progress': JobProgress
  'job:done': JobSummary
  /** The open folder changed on disk: photos added, removed or replaced. */
  'folder:changed': FolderView
  /** Another launch asked for a folder: call folder:launch to open it. */
  'folder:launch-requested': { path: string }
}
export type IpcEventName = keyof IpcEvents
export const ipcEventNames: IpcEventName[] = [
  'job:progress',
  'job:done',
  'folder:changed',
  'folder:launch-requested'
]

export type IpcError = { code: string; message: string }
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError }

/** The API the preload exposes as `window.lume`. */
export type LumeApi = {
  invoke: <C extends IpcChannel>(
    channel: C,
    ...input: IpcInput<C> extends undefined ? [] : [IpcInput<C>]
  ) => Promise<IpcResult<IpcOutput<C>>>
  on: <E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void) => () => void
}

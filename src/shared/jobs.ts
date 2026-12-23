/** Types of a run ("job"): applying one preset to the photos of one folder. */

export type JobChoice = 'redo-all' | 'new-folder'

export type JobRequest = {
  folder: string
  presetId: string
  /** Names of the photos to apply the preset to. */
  include: string[]
  /** Answer to a previous `preset-changed`. */
  choice?: JobChoice
  /** Output folder name the user typed after `output-taken`. */
  outputName?: string
}

export type JobStartResult =
  | { kind: 'started'; jobId: string; outputName: string; total: number; skipped: number }
  /** The output folder holds results of another version of the preset. */
  | { kind: 'preset-changed'; previousVersions: number[]; newFolderName: string }
  /** A folder with that name exists and was not made by Lume (or belongs to another preset). */
  | { kind: 'output-taken'; outputName: string }

export type JobProgress = {
  jobId: string
  done: number
  total: number
  /** Photo just finished. */
  current: string | null
}

/** A run in progress, for a screen that opens in the middle of it. */
export type RunningJob = {
  id: string
  done: number
  /** 0 while the run is still being planned. */
  total: number
}

export type JobFailure = { name: string; message: string }

export type JobSummary = {
  jobId: string
  folder: string
  outputName: string
  /** Edited now. */
  rendered: number
  /** Exact duplicates: the edit was copied, not redone. */
  copied: number
  /** Already done in an earlier run with the same original and preset version. */
  skipped: number
  failed: JobFailure[]
  canceled: boolean
  /** Left undone because of the cancel. */
  remaining: number
}

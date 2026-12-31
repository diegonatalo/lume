/** Types of a run ("job"): applying one preset to the photos of one folder. */

export type JobChoice = 'redo-all' | 'new-folder'

/**
 * What to do with an edit whose original now is another file with the same name:
 * write over it, or leave it alone and write the new one as `<name>-2.jpg`.
 */
export type OriginalsChoice = 'replace' | 'keep'

export type JobRequest = {
  folder: string
  presetId: string
  /** Names of the photos to apply the preset to. */
  include: string[]
  /** Answer to a previous `preset-changed`. */
  choice?: JobChoice
  /** Answer to a previous `originals-changed`. */
  originals?: OriginalsChoice
  /** Output folder name the user typed after `output-taken`. */
  outputName?: string
}

export type JobStartResult =
  | { kind: 'started'; jobId: string; outputName: string; total: number; skipped: number }
  /** The output folder holds results of another version of the preset. */
  | {
      kind: 'preset-changed'
      /** With the current one when only the adjustments differ (a preset made again). */
      previousVersions: number[]
      newFolderName: string
      /** How many of those results are of photos left out of this run. */
      leftOut: number
    }
  /** These edits were made from other originals than the ones now under the same names. */
  | { kind: 'originals-changed'; outputs: string[] }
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

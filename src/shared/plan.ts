import type { Manifest, ManifestEntry } from './manifest'
import { nameKey, uniqueOutputName } from './naming'

export type PresetRef = { id: string; version: number; paramsHash: string }

export type PlanPhoto = { name: string; hash: string }

export type PlanTask =
  | { kind: 'render'; source: string; sourceHash: string; output: string }
  /** Exact duplicate: copies `from` (a file in the output folder) instead of editing again. */
  | { kind: 'copy'; source: string; sourceHash: string; output: string; from: string }

export type JobPlan = {
  tasks: PlanTask[]
  /** Already done with this original and this preset version. */
  skipped: string[]
}

export type PlanResult =
  | { kind: 'plan'; plan: JobPlan }
  /** The folder holds results of another version of the preset: the user decides. */
  | { kind: 'preset-changed'; previousVersions: number[] }

type PlanInput = {
  /** Photos the user included, in gallery order. */
  photos: readonly PlanPhoto[]
  manifest: Manifest | null
  preset: PresetRef
  /** Every file currently in the output folder. */
  outputFiles: readonly string[]
  /** Every photo name in the source folder, included or not. */
  folderNames: readonly string[]
  /** The user chose to redo everything made with another version. */
  redoAll?: boolean
}

const isCurrent = (entry: ManifestEntry, preset: PresetRef): boolean =>
  entry.presetId === preset.id &&
  entry.presetVersion === preset.version &&
  entry.paramsHash === preset.paramsHash

/**
 * Decides what a run does. Pure: the caller reads the folder and the
 * manifest, and carries out the tasks.
 */
export const planJob = ({
  photos,
  manifest,
  preset,
  outputFiles,
  folderNames,
  redoAll = false
}: PlanInput): PlanResult => {
  const entries = manifest?.entries ?? []
  // Results of another version whose original is gone do not block the run.
  const inFolder = new Set(folderNames)
  const stale = entries.filter((e) => !isCurrent(e, preset) && inFolder.has(e.source))
  if (stale.length > 0 && !redoAll) {
    const previousVersions = [...new Set(stale.map((e) => e.presetVersion))].sort((a, b) => a - b)
    return { kind: 'preset-changed', previousVersions }
  }

  const onDisk = new Set(outputFiles.map(nameKey))
  const bySource = new Map(entries.map((e) => [e.source, e]))
  // Names the run must not hand to another photo: every file already there
  // (made by Lume or not) and every name the manifest promised to an original.
  const taken = new Set([...onDisk, ...entries.map((e) => nameKey(e.output))])

  const isUpToDate = (photo: PlanPhoto): boolean => {
    const entry = bySource.get(photo.name)
    return (
      entry !== undefined &&
      entry.sourceHash === photo.hash &&
      isCurrent(entry, preset) &&
      onDisk.has(nameKey(entry.output))
    )
  }

  // Files this run writes over (the photo under that name changed): what they hold now is not
  // what they will hold when the copies are made.
  const rewritten = new Set<string>()
  for (const photo of photos) {
    const entry = bySource.get(photo.name)
    if (entry && !isUpToDate(photo)) rewritten.add(nameKey(entry.output))
  }

  // Output of a finished, current edit per original hash: a duplicate can copy it.
  const doneByHash = new Map<string, string>()
  for (const e of entries) {
    const key = nameKey(e.output)
    if (isCurrent(e, preset) && onDisk.has(key) && !rewritten.has(key))
      doneByHash.set(e.sourceHash, e.output)
  }

  const tasks: PlanTask[] = []
  const skipped: string[] = []
  const renderedByHash = new Map<string, string>()

  for (const photo of photos) {
    const entry = bySource.get(photo.name)
    if (isUpToDate(photo)) {
      skipped.push(photo.name)
      continue
    }

    // Keep the name this original had; otherwise take a free one.
    let output: string
    if (entry) {
      output = entry.output
    } else {
      output = uniqueOutputName(photo.name, taken)
      taken.add(nameKey(output))
    }

    const from = renderedByHash.get(photo.hash) ?? doneByHash.get(photo.hash)
    if (from !== undefined && nameKey(from) !== nameKey(output)) {
      tasks.push({ kind: 'copy', source: photo.name, sourceHash: photo.hash, output, from })
    } else {
      tasks.push({ kind: 'render', source: photo.name, sourceHash: photo.hash, output })
      renderedByHash.set(photo.hash, output)
    }
  }

  return { kind: 'plan', plan: { tasks, skipped } }
}

/** Folder for a preset version the user wants kept apart: `<preset>-v<version>`. */
export const versionedFolderName = (presetId: string, version: number): string =>
  `${presetId}-v${version}`

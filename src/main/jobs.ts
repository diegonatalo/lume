import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import type {
  JobProgress,
  JobRequest,
  JobStartResult,
  JobSummary,
  JobFailure,
  RunningJob
} from '../shared/jobs'
import { emptyManifest, parseManifest, upsertEntry, type Manifest } from '../shared/manifest'
import { MANIFEST_NAME, TMP_SUFFIX, validateFolderName } from '../shared/naming'
import { planJob, versionedFolderName, type PlanTask } from '../shared/plan'
import { canonicalJson, findPreset, presetParams } from '../shared/presets'
import type { Preset } from '../shared/presets/schema'
import { compilePreset, type CompiledPreset } from '../shared/compile'
import { sha256, writeFileAtomic } from './files'
import { AppError } from './ipc'
import type { Scanner } from './scan'

export type RenderRequest = { sourcePath: string; outputPath: string; compiled: CompiledPreset }

/** Runs the heavy part (decode, LUT, encode, write). Worker pool in the app, inline in tests. */
export type Executor = {
  concurrency: number
  render: (request: RenderRequest) => Promise<void>
  close: () => Promise<void>
}

export type JobListener = {
  progress: (progress: JobProgress) => void
  done: (summary: JobSummary) => void
}

type OutputState =
  { kind: 'free' } | { kind: 'lume'; manifest: Manifest; files: string[] } | { kind: 'taken' }

/** Attempts to save the manifest at the end of a run, when the last write failed. */
const MANIFEST_RETRIES = 5
const MANIFEST_RETRY_MS = 300

const isNotFound = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException | null)?.code === 'ENOENT'

/** What is at `<folder>/<name>`: nothing, a Lume output folder (with its manifest) or something else. */
export const inspectOutput = async (dir: string, presetId: string): Promise<OutputState> => {
  try {
    if (!(await stat(dir)).isDirectory()) return { kind: 'taken' }
  } catch (error) {
    if (isNotFound(error)) return { kind: 'free' }
    throw error
  }
  let manifest: Manifest | null
  try {
    manifest = parseManifest(JSON.parse(await readFile(join(dir, MANIFEST_NAME), 'utf8')))
  } catch {
    manifest = null
  }
  if (!manifest || manifest.presetId !== presetId) return { kind: 'taken' }
  const files = (await readdir(dir, { withFileTypes: true }))
    .filter((e) => e.isFile() && e.name !== MANIFEST_NAME && !e.name.endsWith(TMP_SUFFIX))
    .map((e) => e.name)
  return { kind: 'lume', manifest, files }
}

/** Removes `.tmp` leftovers of a run that was interrupted (app closed, crash). */
const removeLeftovers = async (dir: string): Promise<void> => {
  const entries = await readdir(dir, { withFileTypes: true })
  await Promise.all(
    entries
      .filter((e) => e.isFile() && e.name.endsWith(TMP_SUFFIX))
      .map((e) => rm(join(dir, e.name), { force: true }))
  )
}

export const paramsHashOf = (preset: Preset): string => sha256(canonicalJson(presetParams(preset)))

type Options = {
  scanner: Scanner
  /** Built-in and user presets. Defaults to the built-in ones. */
  resolvePreset?: (id: string) => Promise<Preset | undefined>
  /** Bakes a preset into a LUT (loading its .cube if it has one). Defaults to presets without cube. */
  compile?: (preset: Preset) => Promise<CompiledPreset>
  createExecutor: () => Executor
  now?: () => Date
}

export type JobManager = {
  start: (request: JobRequest, listener: JobListener) => Promise<JobStartResult>
  cancel: (jobId: string) => boolean
  cancelAll: () => void
  /** The run in progress in a folder, if any. */
  current: (folder: string) => RunningJob | null
}

export const createJobManager = ({
  scanner,
  createExecutor,
  resolvePreset = async (id) => findPreset(id),
  compile = async (preset) => compilePreset(preset),
  now = () => new Date()
}: Options): JobManager => {
  /** One job per folder: the key is the source folder. */
  const running = new Map<string, RunningJob & { cancel: () => void }>()

  const start = async (request: JobRequest, listener: JobListener): Promise<JobStartResult> => {
    const { folder } = request
    if (running.has(folder))
      throw new AppError('busy', 'Já existe uma aplicação em andamento nesta pasta.')
    const preset = await resolvePreset(request.presetId)
    if (!preset) throw new AppError('unknown-preset', 'Preset não encontrado.')
    const presetRef = { id: preset.id, version: preset.version, paramsHash: paramsHashOf(preset) }

    const outputName =
      request.outputName?.trim() ??
      (request.choice === 'new-folder' ? versionedFolderName(preset.id, preset.version) : preset.id)
    const invalid = validateFolderName(outputName)
    if (invalid) throw new AppError('invalid-output-name', invalid)

    // Reserve the folder before any await, so a double click cannot start two runs.
    const jobId = randomUUID()
    let canceled = false
    const job = { id: jobId, done: 0, total: 0, cancel: () => (canceled = true) }
    running.set(folder, job)
    try {
      const photos = await scanner.scanFolder(folder)
      const wanted = new Set(request.include)
      const included = photos.filter((p) => wanted.has(p.name))
      if (included.length === 0) throw new AppError('nothing-selected', 'Nenhuma foto selecionada.')

      const outputDir = join(folder, outputName)
      const output = await inspectOutput(outputDir, preset.id)
      if (output.kind === 'taken') {
        running.delete(folder)
        return { kind: 'output-taken', outputName }
      }

      const manifest = output.kind === 'lume' ? output.manifest : null
      const result = planJob({
        photos: included,
        manifest,
        preset: presetRef,
        outputFiles: output.kind === 'lume' ? output.files : [],
        folderNames: photos.map((p) => p.name),
        redoAll: request.choice === 'redo-all'
      })
      if (result.kind === 'preset-changed') {
        running.delete(folder)
        return {
          kind: 'preset-changed',
          previousVersions: result.previousVersions,
          newFolderName: versionedFolderName(preset.id, preset.version)
        }
      }

      await mkdir(outputDir, { recursive: true })
      await removeLeftovers(outputDir)
      const manifestPath = join(outputDir, MANIFEST_NAME)
      let current = manifest ?? emptyManifest(preset.id)
      // Claims the folder for Lume even if the run is canceled before the first photo.
      if (!manifest) await writeFileAtomic(manifestPath, JSON.stringify(current, null, 2))

      const { tasks, skipped } = result.plan
      job.total = tasks.length
      const compiled = await compile(preset)
      void run({
        jobId,
        folder,
        outputDir,
        outputName,
        tasks,
        skipped: skipped.length,
        compiled,
        presetRef,
        isCanceled: () => canceled,
        record: (task) => {
          current = upsertEntry(current, {
            source: task.source,
            sourceHash: task.sourceHash,
            presetId: preset.id,
            presetVersion: preset.version,
            paramsHash: presetRef.paramsHash,
            output: task.output,
            createdAt: now().toISOString()
          })
          return JSON.stringify(current, null, 2)
        },
        manifestPath,
        listener: {
          progress: (progress) => {
            job.done = progress.done
            listener.progress(progress)
          },
          done: listener.done
        }
      }).finally(() => running.delete(folder))

      return { kind: 'started', jobId, outputName, total: tasks.length, skipped: skipped.length }
    } catch (error) {
      running.delete(folder)
      throw error
    }
  }

  type RunInput = {
    jobId: string
    folder: string
    outputDir: string
    outputName: string
    tasks: PlanTask[]
    skipped: number
    compiled: CompiledPreset
    presetRef: { paramsHash: string }
    isCanceled: () => boolean
    /** Adds the task to the manifest and returns the manifest's new text. */
    record: (task: PlanTask) => string
    manifestPath: string
    listener: JobListener
  }

  const run = async (input: RunInput): Promise<void> => {
    const { jobId, folder, outputDir, tasks, compiled, listener } = input
    const failed: JobFailure[] = []
    let rendered = 0
    let copied = 0
    let done = 0
    // Results that were not written: a file under that name is from an earlier run.
    const notWritten = new Set<string>()
    // Manifest writes go one after the other, each with the latest state. One that fails (another
    // program holding the file) is made up for by the next, or by the last attempts at the end.
    let manifestText = ''
    let manifestSaved = true
    const saveManifest = async (): Promise<void> => {
      manifestSaved = false
      await writeFileAtomic(input.manifestPath, manifestText)
      manifestSaved = true
    }
    let manifestWrite: Promise<void> = Promise.resolve()

    const finish = (task: PlanTask, ok: boolean): void => {
      done++
      if (ok) {
        manifestText = input.record(task)
        manifestWrite = manifestWrite
          .then(saveManifest)
          .catch((error) => console.warn('[jobs] manifest write failed, will retry', error))
      } else {
        notWritten.add(task.output)
      }
      listener.progress({ jobId, done, total: tasks.length, current: task.source })
    }

    const renderTask = async (task: PlanTask): Promise<void> => {
      const outputPath = join(outputDir, task.output)
      const tmp = outputPath + TMP_SUFFIX
      try {
        await executor.render({ sourcePath: join(folder, task.source), outputPath: tmp, compiled })
        await rename(tmp, outputPath)
        rendered++
        finish(task, true)
      } catch (error) {
        await rm(tmp, { force: true })
        failed.push({ name: task.source, message: describeError(error) })
        finish(task, false)
      }
    }

    const copyTask = async (task: Extract<PlanTask, { kind: 'copy' }>): Promise<void> => {
      const outputPath = join(outputDir, task.output)
      const tmp = outputPath + TMP_SUFFIX
      // The copy's source failed to render: edit this one on its own.
      if (notWritten.has(task.from)) return renderTask({ ...task, kind: 'render' })
      try {
        await copyFile(join(outputDir, task.from), tmp)
        await rename(tmp, outputPath)
        copied++
        finish(task, true)
      } catch (error) {
        await rm(tmp, { force: true })
        if (isNotFound(error)) return renderTask({ ...task, kind: 'render' })
        failed.push({ name: task.source, message: describeError(error) })
        finish(task, false)
      }
    }

    const executor = createExecutor()
    const renders = tasks.filter((t) => t.kind === 'render')
    const copies = tasks.filter((t) => t.kind === 'copy')
    let next = 0
    try {
      const workers = Array.from(
        { length: Math.min(executor.concurrency, renders.length) },
        async () => {
          while (next < renders.length && !input.isCanceled()) await renderTask(renders[next++])
        }
      )
      await Promise.all(workers)
      for (const task of copies) {
        if (input.isCanceled()) break
        await copyTask(task)
      }
      await manifestWrite
      for (let left = MANIFEST_RETRIES; !manifestSaved && left > 0; left--) {
        await setTimeout(MANIFEST_RETRY_MS)
        await saveManifest().catch(() => {})
      }
      if (!manifestSaved) await saveManifest()
    } catch (error) {
      console.error('[jobs] manifest write failed', error)
      failed.push({ name: '.lume.json', message: describeError(error) })
    } finally {
      await executor.close()
    }

    listener.done({
      jobId,
      folder,
      outputName: input.outputName,
      rendered,
      copied,
      skipped: input.skipped,
      failed,
      canceled: input.isCanceled(),
      remaining: tasks.length - done
    })
  }

  const cancel = (jobId: string): boolean => {
    for (const job of running.values()) {
      if (job.id === jobId) {
        job.cancel()
        return true
      }
    }
    return false
  }

  const cancelAll = (): void => {
    for (const job of running.values()) job.cancel()
  }

  const current = (folder: string): RunningJob | null => {
    const job = running.get(folder)
    return job ? { id: job.id, done: job.done, total: job.total } : null
  }

  return { start, cancel, cancelAll, current }
}

const describeError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  if (/unsupported image format|Input file contains unsupported/i.test(message)) {
    return 'Formato não suportado ou arquivo corrompido.'
  }
  if (/ENOSPC/.test(message)) return 'Sem espaço em disco.'
  if (/EACCES|EPERM|EBUSY/.test(message)) return 'Sem permissão para gravar ou arquivo em uso.'
  return 'Não foi possível editar esta foto.'
}

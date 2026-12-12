/**
 * Worker thread: decodes, applies the preset and writes the JPEG. One photo
 * at a time; the main thread runs (cores - 1) of these.
 */
import { writeFile } from 'node:fs/promises'
import { parentPort } from 'node:worker_threads'
import type { Preset } from '../shared/presets/schema'
import { compilePreset, renderJpeg, type CompiledPreset } from './render'
import { sharp } from './sharp-setup'

// Parallelism comes from the workers; libvips threads inside each would compete.
sharp.concurrency(1)

export type WorkerRequest = { id: number; sourcePath: string; outputPath: string; preset: Preset }
export type WorkerResponse = { id: number; ok: true } | { id: number; ok: false; message: string }

const compiled = new Map<string, CompiledPreset>()

const compiledFor = (preset: Preset): CompiledPreset => {
  const key = `${preset.id}@${preset.version}:${JSON.stringify(preset.operations)}:${JSON.stringify(preset.vignette)}`
  let c = compiled.get(key)
  if (!c) {
    c = compilePreset(preset)
    compiled.set(key, c)
  }
  return c
}

parentPort?.on('message', async (request: WorkerRequest) => {
  let response: WorkerResponse
  try {
    const jpeg = await renderJpeg(compiledFor(request.preset), request.sourcePath)
    await writeFile(request.outputPath, jpeg)
    response = { id: request.id, ok: true }
  } catch (error) {
    response = {
      id: request.id,
      ok: false,
      message: error instanceof Error ? error.message : String(error)
    }
  }
  parentPort?.postMessage(response)
})

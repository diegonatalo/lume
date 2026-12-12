/**
 * Worker thread: decodes, applies the preset and writes the JPEG. One photo
 * at a time; the main thread runs (cores - 1) of these.
 */
import { writeFile } from 'node:fs/promises'
import { parentPort } from 'node:worker_threads'
import type { CompiledPreset } from '../shared/compile'
import { renderJpeg } from './render'
import { sharp } from './sharp-setup'

// Parallelism comes from the workers; libvips threads inside each would compete.
sharp.concurrency(1)

export type WorkerRequest = {
  id: number
  sourcePath: string
  outputPath: string
  compiled: CompiledPreset
}
export type WorkerResponse = { id: number; ok: true } | { id: number; ok: false; message: string }

parentPort?.on('message', async (request: WorkerRequest) => {
  let response: WorkerResponse
  try {
    await writeFile(request.outputPath, await renderJpeg(request.compiled, request.sourcePath))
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

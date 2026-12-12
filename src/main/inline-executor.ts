import { writeFile } from 'node:fs/promises'
import type { Executor } from './jobs'
import { compilePreset, renderJpeg, type CompiledPreset } from './render'

/** Runs renders in the current thread. Used by tests; the app uses the worker pool. */
export const createInlineExecutor = (concurrency = 2): Executor => {
  const compiled = new Map<string, CompiledPreset>()
  return {
    concurrency,
    render: async ({ sourcePath, outputPath, preset }) => {
      const key = `${preset.id}@${preset.version}`
      let c = compiled.get(key)
      if (!c) {
        c = compilePreset(preset)
        compiled.set(key, c)
      }
      await writeFile(outputPath, await renderJpeg(c, sourcePath))
    },
    close: async () => {}
  }
}

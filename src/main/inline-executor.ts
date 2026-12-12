import { writeFile } from 'node:fs/promises'
import type { Executor } from './jobs'
import { renderJpeg } from './render'

/** Runs renders in the current thread. Used by tests; the app uses the worker pool. */
export const createInlineExecutor = (concurrency = 2): Executor => ({
  concurrency,
  render: async ({ sourcePath, outputPath, compiled }) => {
    await writeFile(outputPath, await renderJpeg(compiled, sourcePath))
  },
  close: async () => {}
})

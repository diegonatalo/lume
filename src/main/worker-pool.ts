import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'
import type { Executor, RenderRequest } from './jobs'
import type { WorkerRequest, WorkerResponse } from './worker'

/** Cores minus one, leaving one for the interface and the main process. */
export const defaultPoolSize = (): number => Math.max(1, availableParallelism() - 1)

type Pending = { resolve: () => void; reject: (error: Error) => void }

/**
 * Executor backed by worker threads. Each worker takes one photo at a time,
 * so the job manager never sends more than `size` at once.
 */
export const createWorkerExecutor = (workerPath: string, size = defaultPoolSize()): Executor => {
  const idle: Worker[] = []
  const all = new Set<Worker>()
  const pending = new Map<number, Pending>()
  const owner = new Map<number, Worker>()
  let nextId = 0

  const spawn = (): Worker => {
    const worker = new Worker(workerPath)
    all.add(worker)
    worker.on('message', (response: WorkerResponse) => {
      const job = pending.get(response.id)
      pending.delete(response.id)
      owner.delete(response.id)
      idle.push(worker)
      if (!job) return
      if (response.ok) job.resolve()
      else job.reject(new Error(response.message))
    })
    // A crashed worker fails its photo; the next request spawns a fresh one.
    const fail = (error: Error): void => {
      all.delete(worker)
      const index = idle.indexOf(worker)
      if (index >= 0) idle.splice(index, 1)
      for (const [id, w] of owner) {
        if (w !== worker) continue
        pending.get(id)?.reject(error)
        pending.delete(id)
        owner.delete(id)
      }
    }
    worker.on('error', fail)
    worker.on('exit', (code) => {
      if (all.has(worker)) fail(new Error(`Worker stopped (code ${code})`))
    })
    return worker
  }

  const render = (request: RenderRequest): Promise<void> =>
    new Promise((resolve, reject) => {
      const worker = idle.pop() ?? spawn()
      const id = nextId++
      pending.set(id, { resolve, reject })
      owner.set(id, worker)
      const message: WorkerRequest = { id, ...request }
      worker.postMessage(message)
    })

  const close = async (): Promise<void> => {
    const workers = [...all]
    all.clear()
    idle.length = 0
    await Promise.all(workers.map((w) => w.terminate()))
  }

  return { concurrency: size, render, close }
}

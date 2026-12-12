import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFolderWatcher, type WatchFn } from './watcher'

type Fake = { emit: (name: string | null) => void; fail: () => void; closed: boolean }

const fakeWatch = (): { watchFn: WatchFn; watched: Map<string, Fake> } => {
  const watched = new Map<string, Fake>()
  const watchFn: WatchFn = (folder, listener) => {
    let onError: () => void = () => {}
    const fake: Fake = {
      emit: (name) => listener('rename', name),
      fail: () => onError(),
      closed: false
    }
    watched.set(folder, fake)
    const handle = {
      close: () => {
        fake.closed = true
      },
      on: (event: string, cb: () => void) => {
        if (event === 'error') onError = cb
        return handle
      }
    }
    return handle as unknown as ReturnType<WatchFn>
  }
  return { watchFn, watched }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('createFolderWatcher', () => {
  it('reports one change per burst of photo events', () => {
    vi.useFakeTimers()
    const onChange = vi.fn()
    const { watchFn, watched } = fakeWatch()
    const watcher = createFolderWatcher({ onChange, watchFn, debounceMs: 100 })
    watcher.watch('/fotos')
    const fake = watched.get('/fotos')!
    fake.emit('a.jpg')
    vi.advanceTimersByTime(50)
    fake.emit('b.PNG')
    fake.emit(null)
    vi.advanceTimersByTime(99)
    expect(onChange).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onChange).toHaveBeenCalledExactlyOnceWith('/fotos')
  })

  it("ignores the app's own files and other files", () => {
    vi.useFakeTimers()
    const onChange = vi.fn()
    const { watchFn, watched } = fakeWatch()
    createFolderWatcher({ onChange, watchFn, debounceMs: 10 }).watch('/fotos')
    for (const name of ['a.jpg.tmp', '.lume.json', 'dark-aesthetic', 'notes.txt', 'x.heic']) {
      watched.get('/fotos')!.emit(name)
    }
    vi.advanceTimersByTime(100)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('switches folders and drops pending changes of the old one', () => {
    vi.useFakeTimers()
    const onChange = vi.fn()
    const { watchFn, watched } = fakeWatch()
    const watcher = createFolderWatcher({ onChange, watchFn, debounceMs: 10 })
    watcher.watch('/a')
    watched.get('/a')!.emit('x.jpg')
    watcher.watch('/b')
    expect(watched.get('/a')!.closed).toBe(true)
    expect(watcher.current()).toBe('/b')
    vi.advanceTimersByTime(100)
    expect(onChange).not.toHaveBeenCalled()
    watcher.stop()
    expect(watched.get('/b')!.closed).toBe(true)
    expect(watcher.current()).toBeNull()
  })

  it('stops and reports when the folder cannot be watched any more', () => {
    const onError = vi.fn()
    const { watchFn, watched } = fakeWatch()
    const watcher = createFolderWatcher({ onChange: vi.fn(), onError, watchFn })
    watcher.watch('/a')
    watched.get('/a')!.fail()
    expect(onError).toHaveBeenCalledWith('/a')
    expect(watcher.current()).toBeNull()
  })

  it('reports a folder it cannot start watching', () => {
    const onError = vi.fn()
    const watcher = createFolderWatcher({ onChange: vi.fn(), onError })
    watcher.watch(join(tmpdir(), 'lume-does-not-exist-' + Date.now()))
    expect(onError).toHaveBeenCalled()
    expect(watcher.current()).toBeNull()
  })

  it('sees a photo added to a real folder', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'lume-watch-'))
    try {
      const changed = new Promise<string>((resolve) => {
        const watcher = createFolderWatcher({
          debounceMs: 50,
          onChange: (f) => {
            watcher.stop()
            resolve(f)
          }
        })
        watcher.watch(folder)
      })
      writeFileSync(join(folder, 'nova.jpg'), 'x')
      expect(await changed).toBe(folder)
    } finally {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
    }
  })
})

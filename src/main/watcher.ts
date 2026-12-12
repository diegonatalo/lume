import { watch as fsWatch, type FSWatcher } from 'node:fs'
import { isInputImage } from '../shared/naming'

export type WatchFn = (
  folder: string,
  listener: (event: string, fileName: string | null) => void
) => Pick<FSWatcher, 'close' | 'on'>

export type FolderWatcher = {
  /** Watches `folder` (top level only), replacing what was watched before. */
  watch: (folder: string) => void
  stop: () => void
  /** The folder being watched, if any. */
  current: () => string | null
}

export type FolderWatcherOptions = {
  /** Called once per burst of changes, after `debounceMs` without new ones. */
  onChange: (folder: string) => void
  /** The folder vanished or cannot be watched any more. */
  onError?: (folder: string) => void
  debounceMs?: number
  watchFn?: WatchFn
}

/**
 * Watches the open folder for photos added, removed or replaced. Changes to
 * other files (the app's `.tmp` files, the manifest, subfolders) are ignored;
 * an event without a file name counts, since it may hide a photo.
 */
export const createFolderWatcher = ({
  onChange,
  onError,
  debounceMs = 400,
  watchFn = (folder, listener) => fsWatch(folder, { persistent: false }, listener)
}: FolderWatcherOptions): FolderWatcher => {
  let watcher: Pick<FSWatcher, 'close'> | null = null
  let folder: string | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const stop = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    watcher?.close()
    watcher = null
    folder = null
  }

  const watch = (next: string): void => {
    if (folder === next && watcher) return
    stop()
    try {
      const target = next
      const handle = watchFn(target, (_event, fileName) => {
        if (fileName !== null && !isInputImage(fileName)) return
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          timer = null
          if (folder === target) onChange(target)
        }, debounceMs)
      })
      handle.on('error', () => {
        if (folder !== target) return
        stop()
        onError?.(target)
      })
      watcher = handle
      folder = target
    } catch {
      // The folder cannot be watched (removed, network drive): no live updates.
      onError?.(next)
    }
  }

  return { watch, stop, current: () => folder }
}

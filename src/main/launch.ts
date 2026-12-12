import { stat } from 'node:fs/promises'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isInputImage } from '../shared/naming'

/**
 * The path the app was asked to open (Explorer's "Abrir no Lume" or
 * `lume <pasta>`), from a command line. `defaultApp` is true when running
 * through the `electron` binary, whose second argument is the app's script.
 * Chromium and Node switches (`--...`) are ignored.
 */
export const pathFromArgv = (
  argv: readonly string[],
  defaultApp: boolean,
  cwd: string
): string | null => {
  // Switches can come before the script (`electron --inspect=0 out/main/index.js`).
  const args = argv.slice(1).filter((arg) => arg !== '' && !arg.startsWith('-'))
  const candidate = args[defaultApp ? 1 : 0]
  if (candidate === undefined) return null
  // Linux file managers may pass a file:// URL (Exec=lume %U).
  if (/^file:\/\//i.test(candidate)) {
    try {
      return resolve(fileURLToPath(candidate))
    } catch {
      return null
    }
  }
  return isAbsolute(candidate) ? resolve(candidate) : resolve(cwd, candidate)
}

/**
 * The folder to open for a launch path: the folder itself, or the folder of
 * a photo (so "Abrir com" on a photo works too). Null for anything else.
 */
export const folderForLaunch = async (path: string): Promise<string | null> => {
  try {
    const info = await stat(path)
    if (info.isDirectory()) return path
    if (info.isFile() && isInputImage(path)) return dirname(path)
  } catch {
    // Missing or unreadable: there is nothing to open.
  }
  return null
}

import { stat } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { AppError } from './ipc'
import type { SettingsStore } from './settings'

/**
 * Folders the renderer may name. Only folders the user picked in the system
 * dialog (in this session or before, kept in the recent list) are accepted.
 */
export type FolderAccess = {
  /** Records a folder the user just picked in the dialog; returns it normalized. */
  allow: (path: string) => string
  authorize: (path: string) => Promise<string>
}

export const createFolderAccess = (settings: SettingsStore): FolderAccess => {
  const picked = new Set<string>()

  const normalize = (path: string): string => resolve(path)

  const allow = (path: string): string => {
    const folder = normalize(path)
    picked.add(folder)
    return folder
  }

  /** Throws unless `path` was picked by the user and still is a folder. */
  const authorize = async (path: string): Promise<string> => {
    const folder = normalize(path)
    const { recentFolders } = await settings.load()
    if (!picked.has(folder) && !recentFolders.map(normalize).includes(folder)) {
      throw new AppError('forbidden-folder', 'Abra esta pasta pelo botão "Escolher pasta".')
    }
    try {
      if (!(await stat(folder)).isDirectory()) throw new Error('not a directory')
    } catch {
      throw new AppError('folder-missing', 'A pasta não existe mais ou não pode ser aberta.')
    }
    return folder
  }

  return { allow, authorize }
}

export const folderName = (path: string): string => basename(path) || path

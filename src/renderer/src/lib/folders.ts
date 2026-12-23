import { analyzeGallery, compareNames } from '../../../shared/gallery'
import type { FolderView, ScannedFolder } from '../../../shared/ipc'
import { call } from './api'

/** Photos in natural order, with duplicates and similar ones marked. */
export const toFolderView = (folder: ScannedFolder): FolderView => ({
  ...folder,
  photos: analyzeGallery(folder.photos.toSorted((a, b) => compareNames(a.name, b.name)))
})

const viewOrNull = (folder: ScannedFolder | null): FolderView | null =>
  folder && toFolderView(folder)

/** Null if the person canceled the dialog. */
export const pickFolder = async (): Promise<FolderView | null> =>
  viewOrNull(await call('folder_pick'))

export const openFolder = async (path: string): Promise<FolderView> =>
  toFolderView(await call('folder_open', { path }))

/** The folder the app was launched with, once. */
export const launchedFolder = async (): Promise<FolderView | null> =>
  viewOrNull(await call('folder_launch'))

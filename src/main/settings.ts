import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { writeFileAtomic } from './files'

const MAX_RECENT = 8

const settingsSchema = z.object({
  recentFolders: z.array(z.string()).max(MAX_RECENT).default([])
})

export type Settings = z.infer<typeof settingsSchema>

/** App settings in `<userData>/settings.json`. Invalid or missing files fall back to defaults. */
export type SettingsStore = {
  load: () => Promise<Settings>
  addRecent: (folder: string) => Promise<string[]>
  removeRecent: (folder: string) => Promise<string[]>
}

export const createSettingsStore = (userDataDir: string): SettingsStore => {
  const file = join(userDataDir, 'settings.json')
  let current: Settings | null = null

  const load = async (): Promise<Settings> => {
    if (current) return current
    try {
      const parsed = settingsSchema.safeParse(JSON.parse(await readFile(file, 'utf8')))
      current = parsed.success ? parsed.data : { recentFolders: [] }
    } catch {
      current = { recentFolders: [] }
    }
    return current
  }

  const save = async (next: Settings): Promise<void> => {
    current = next
    await mkdir(userDataDir, { recursive: true })
    await writeFileAtomic(file, JSON.stringify(next, null, 2))
  }

  /** Moves `folder` to the top of the recent list. */
  const addRecent = async (folder: string): Promise<string[]> => {
    const settings = await load()
    const recentFolders = [folder, ...settings.recentFolders.filter((f) => f !== folder)].slice(
      0,
      MAX_RECENT
    )
    await save({ ...settings, recentFolders })
    return recentFolders
  }

  const removeRecent = async (folder: string): Promise<string[]> => {
    const settings = await load()
    const recentFolders = settings.recentFolders.filter((f) => f !== folder)
    await save({ ...settings, recentFolders })
    return recentFolders
  }

  return { load, addRecent, removeRecent }
}

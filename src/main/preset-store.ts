import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { CubeError, parseCube, type CubeLut } from '../shared/cube'
import { builtInPresets, canonicalJson, presetParams } from '../shared/presets'
import { presetSchema, type Preset, type PresetDraft } from '../shared/presets/schema'
import { slugify, uniqueId } from '../shared/presets/slug'
import { sha256, writeFileAtomic } from './files'
import { AppError } from './ipc'

export type StoredPreset = Preset & { builtIn: boolean }

export type PresetStore = {
  /** Built-in presets first, then the user's, by name. */
  list: () => Promise<StoredPreset[]>
  find: (id: string) => Promise<StoredPreset | undefined>
  /**
   * Creates (no id) or updates one of the user's presets. The version goes up
   * only when the result changes (operations or vignette), so the manifest of
   * earlier runs notices it; renaming keeps the version.
   */
  save: (draft: PresetDraft) => Promise<StoredPreset>
  remove: (id: string) => Promise<void>
  /** Validates a `.cube` file, keeps a copy and creates a preset that uses it. */
  importCube: (path: string) => Promise<StoredPreset>
  loadCube: (sha256: string) => Promise<CubeLut>
}

const MAX_CUBE_BYTES = 64 * 1024 * 1024

/** The user's presets, one JSON file each in `<userData>/presets`. Invalid files are skipped. */
export const createPresetStore = (dir: string): PresetStore => {
  const builtInIds = new Set(builtInPresets.map((p) => p.id))

  const readUserPresets = async (): Promise<Preset[]> => {
    let names: string[]
    try {
      names = (await readdir(dir)).filter((n) => n.endsWith('.json'))
    } catch {
      return []
    }
    const presets: Preset[] = []
    for (const name of names) {
      try {
        const parsed = presetSchema.safeParse(JSON.parse(await readFile(join(dir, name), 'utf8')))
        if (
          parsed.success &&
          !builtInIds.has(parsed.data.id) &&
          name === `${parsed.data.id}.json`
        ) {
          presets.push(parsed.data)
        }
      } catch {
        // Unreadable file: ignored, never deleted.
      }
    }
    return presets.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  }

  const list = async (): Promise<StoredPreset[]> => [
    ...builtInPresets.map((p) => ({ ...p, builtIn: true })),
    ...(await readUserPresets()).map((p) => ({ ...p, builtIn: false }))
  ]

  const find = async (id: string): Promise<StoredPreset | undefined> =>
    (await list()).find((p) => p.id === id)

  const save = async (draft: PresetDraft): Promise<StoredPreset> => {
    const user = await readUserPresets()
    let preset: Preset
    if (draft.id === undefined) {
      const taken = new Set([...builtInIds, ...user.map((p) => p.id)])
      preset = { ...draft, id: uniqueId(slugify(draft.name), taken), version: 1 }
    } else {
      if (builtInIds.has(draft.id)) {
        throw new AppError(
          'read-only-preset',
          'Os presets do app não podem ser alterados. Salve como um preset novo.'
        )
      }
      const current = user.find((p) => p.id === draft.id)
      if (!current) throw new AppError('unknown-preset', 'Preset não encontrado.')
      const next = { ...draft, id: current.id, version: current.version }
      const changed = canonicalJson(presetParams(next)) !== canonicalJson(presetParams(current))
      preset = { ...next, version: changed ? current.version + 1 : current.version }
    }
    const valid = presetSchema.parse(preset)
    await mkdir(dir, { recursive: true })
    await writeFileAtomic(join(dir, `${valid.id}.json`), JSON.stringify(valid, null, 2))
    return { ...valid, builtIn: false }
  }

  const remove = async (id: string): Promise<void> => {
    if (builtInIds.has(id))
      throw new AppError('read-only-preset', 'Os presets do app não podem ser apagados.')
    const user = await readUserPresets()
    if (!user.some((p) => p.id === id))
      throw new AppError('unknown-preset', 'Preset não encontrado.')
    await rm(join(dir, `${id}.json`), { force: true })
  }

  const cubesDir = join(dir, 'cubes')
  const cubePath = (hash: string): string => join(cubesDir, `${hash}.cube`)

  const importCube = async (path: string): Promise<StoredPreset> => {
    if ((await stat(path)).size > MAX_CUBE_BYTES) {
      throw new AppError('invalid-cube', 'Arquivo grande demais para uma LUT .cube.')
    }
    const text = await readFile(path, 'utf8')
    let cube: CubeLut
    try {
      cube = parseCube(text)
    } catch (error) {
      if (error instanceof CubeError) throw new AppError('invalid-cube', error.message)
      throw error
    }
    const hash = sha256(text)
    await mkdir(cubesDir, { recursive: true })
    await writeFileAtomic(cubePath(hash), text)
    const file = basename(path)
    const name =
      (cube.title ?? basename(file, extname(file))).trim().slice(0, 60) || 'LUT importada'
    return save({
      name,
      description: `LUT importada de ${file}.`.slice(0, 200),
      cube: { file, sha256: hash },
      operations: []
    })
  }

  const loadCube = async (hash: string): Promise<CubeLut> => {
    const text = await readFile(cubePath(hash), 'utf8')
    if (sha256(text) !== hash) throw new AppError('invalid-cube', 'O arquivo da LUT foi alterado.')
    return parseCube(text)
  }

  return { list, find, save, remove, importCube, loadCube }
}

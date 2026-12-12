import { compilePreset, type CompiledPreset } from '../shared/compile'
import type { CubeLut } from '../shared/cube'
import type { Preset } from '../shared/presets/schema'
import { paramsHashOf } from './jobs'

/** Compiles presets once per version of their parameters, loading the .cube data when needed. */
export const createPresetCompiler = (
  loadCube: (sha256: string) => Promise<CubeLut>
): ((preset: Preset) => Promise<CompiledPreset>) => {
  const cache = new Map<string, Promise<CompiledPreset>>()
  return (preset) => {
    const key = `${preset.id}@${preset.version}:${paramsHashOf(preset)}`
    let compiled = cache.get(key)
    if (!compiled) {
      compiled = (async () =>
        compilePreset(preset, preset.cube ? await loadCube(preset.cube.sha256) : null))()
      compiled.catch(() => cache.delete(key))
      cache.set(key, compiled)
    }
    return compiled
  }
}

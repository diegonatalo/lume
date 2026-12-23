import bwMatte from './bw-matte.json'
import cleanBright from './clean-bright.json'
import darkAesthetic from './dark-aesthetic.json'
import filmWarm from './film-warm.json'
import type { Preset } from './schema'

/** Presets that ship with the app, for the tests: the page gets them from the app. */
export const presets = [darkAesthetic, filmWarm, bwMatte, cleanBright] as Preset[]

export const findPreset = (id: string): Preset | undefined => presets.find((p) => p.id === id)

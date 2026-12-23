const KEY = 'lume.zoom'

/** The sizes of the page, 1 being the normal one. */
const SIZES = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]

/** The size picked in the last run. */
export const savedZoom = (): number => {
  const saved = Number(localStorage.getItem(KEY))
  return SIZES.includes(saved) ? saved : 1
}

export const saveZoom = (zoom: number): void => localStorage.setItem(KEY, String(zoom))

type Shortcut = Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'key'>

/** The size after a shortcut of the browsers: Ctrl with +, − or 0. Null for any other key. */
export const zoomAfter = (zoom: number, { ctrlKey, altKey, key }: Shortcut): number | null => {
  if (!ctrlKey || altKey) return null
  if (key === '0') return 1
  if (key === '+' || key === '=') return SIZES.find((size) => size > zoom) ?? zoom
  if (key === '-' || key === '_') return SIZES.findLast((size) => size < zoom) ?? zoom
  return null
}

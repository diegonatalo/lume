import type { GalleryPhoto } from '../../../shared/gallery'

/**
 * What the person marked (true) or unmarked, by name. It outlives the photo leaving the list: one
 * that another program is saving comes back as it was.
 */
export type Choices = ReadonlyMap<string, boolean>

/**
 * Selected names: what the person chose and, for the photos they did not touch, the default for
 * the folder as it is now (first copy of each duplicate group, nothing Lume already edited).
 */
export const selectionOf = (photos: readonly GalleryPhoto[], choices: Choices): Set<string> =>
  new Set(photos.filter((p) => choices.get(p.name) ?? p.includedByDefault).map((p) => p.name))

export const choose = (choices: Choices, names: readonly string[], selected: boolean): Choices =>
  new Map([...choices, ...names.map((name) => [name, selected] as const)])

/** Selected names in gallery order (the order the run uses). */
export const selectedInOrder = (
  photos: readonly GalleryPhoto[],
  selection: ReadonlySet<string>
): string[] => photos.filter((p) => selection.has(p.name)).map((p) => p.name)

/** Selected photos already edited by Lume: applying again stacks the effect. */
export const selectedEdited = (
  photos: readonly GalleryPhoto[],
  selection: ReadonlySet<string>
): number => photos.filter((p) => p.lumeMark !== null && selection.has(p.name)).length

/**
 * "2 fotos novas e 1 removida", or null when the names did not change. A photo that is there but
 * could not be read now was not removed.
 */
export const describeFolderChange = (
  before: readonly GalleryPhoto[],
  after: readonly GalleryPhoto[],
  unreadable: readonly string[] = []
): string | null => {
  const old = new Set(before.map((p) => p.name))
  const now = new Set([...after.map((p) => p.name), ...unreadable])
  const added = after.filter((p) => !old.has(p.name)).length
  const removed = before.filter((p) => !now.has(p.name)).length
  const parts: string[] = []
  if (added) parts.push(added === 1 ? '1 foto nova' : `${added} fotos novas`)
  if (removed) {
    const noun = added ? '' : removed === 1 ? ' foto' : ' fotos'
    parts.push(`${removed}${noun} ${removed === 1 ? 'removida' : 'removidas'}`)
  }
  return parts.length ? `Pasta atualizada: ${parts.join(' e ')}.` : null
}

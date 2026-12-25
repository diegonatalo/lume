import type { GalleryPhoto } from '../../../shared/gallery'

/** Names selected when a folder opens: first copy of each duplicate group, nothing Lume already edited. */
export const defaultSelection = (photos: readonly GalleryPhoto[]): Set<string> =>
  new Set(photos.filter((p) => p.includedByDefault).map((p) => p.name))

export const toggle = (selection: ReadonlySet<string>, name: string): Set<string> => {
  const next = new Set(selection)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  return next
}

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
 * Selection after the folder changed on disk: photos still there keep their
 * state, new ones start with the default, removed ones drop out.
 */
export const mergeSelection = (
  before: readonly GalleryPhoto[],
  selection: ReadonlySet<string>,
  after: readonly GalleryPhoto[]
): Set<string> => {
  const known = new Set(before.map((p) => p.name))
  return new Set(
    after
      .filter((p) => (known.has(p.name) ? selection.has(p.name) : p.includedByDefault))
      .map((p) => p.name)
  )
}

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

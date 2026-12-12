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

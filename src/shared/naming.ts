/** Input formats the app reads. HEIC is out: the prebuilt sharp cannot decode it. */
export const INPUT_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.avif'] as const

export const TMP_SUFFIX = '.tmp'
export const MANIFEST_NAME = '.lume.json'

export const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : ''
}

export const stemOf = (name: string): string => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

/** A top-level file the gallery lists: a supported image that is not a leftover `.tmp`. */
export const isInputImage = (name: string): boolean =>
  !name.toLowerCase().endsWith(TMP_SUFFIX) &&
  (INPUT_EXTENSIONS as readonly string[]).includes(extensionOf(name))

/** A bare file name: no folders, not `.` or `..`. Guards names read from a manifest on disk. */
export const isPlainFileName = (name: string): boolean =>
  name.length > 0 && name !== '.' && name !== '..' && !/[/\\:]/.test(name) && !/\p{Cc}/u.test(name)

/** Comparison key for file names: Windows and macOS file systems ignore case. */
export const nameKey = (name: string): string => name.normalize('NFC').toLowerCase()

/**
 * Picks `<stem>.jpg`, or `<stem>-2.jpg`, `<stem>-3.jpg`... if the name is
 * taken. `taken` holds name keys and is not changed.
 */
export const uniqueOutputName = (sourceName: string, taken: ReadonlySet<string>): string => {
  const stem = stemOf(sourceName)
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? `${stem}.jpg` : `${stem}-${n}.jpg`
    if (!taken.has(nameKey(candidate))) return candidate
  }
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i

/** A folder name the user may type for the output: one level, portable, not hidden. */
export const validateFolderName = (name: string): string | null => {
  const trimmed = name.trim()
  if (!trimmed) return 'Digite um nome.'
  if (trimmed.length > 64) return 'Use até 64 caracteres.'
  if (/[<>:"/\\|?*]/.test(trimmed) || /\p{Cc}/u.test(trimmed)) {
    return 'Não use / \\ : * ? " < > |.'
  }
  if (trimmed.startsWith('.')) return 'O nome não pode começar com ponto.'
  if (trimmed.endsWith('.')) return 'O nome não pode terminar com ponto.'
  if (WINDOWS_RESERVED.test(trimmed)) return 'Esse nome é reservado pelo Windows.'
  return null
}

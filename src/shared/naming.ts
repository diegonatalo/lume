const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i

/**
 * A folder name the user may type for the output: one level, portable, not hidden. Answers while
 * the person types; the app checks again (`src-tauri/src/naming.rs`, tested with the same cases).
 */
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

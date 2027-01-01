/**
 * Reads the Explorer context-menu entries from src-tauri/installer.nsh, so tests
 * can check the registry keys and run the exact command Explorer would.
 */
export type ContextMenuEntry = { key: string; label: string; command: string }

export const parseContextMenu = (
  nsh: string
): { install: ContextMenuEntry[]; removed: string[] } => {
  const defines = new Map<string, string>()
  for (const [, name, value] of nsh.matchAll(/^!define\s+(\w+)\s+"([^"]*)"/gm))
    defines.set(name, value)
  const expand = (text: string): string =>
    text.replace(/\$\{(\w+)\}/g, (whole, name: string) => defines.get(name) ?? whole)

  const macro = (name: string): string => {
    const match = new RegExp(`!macro ${name}\\n([\\s\\S]*?)!macroend`).exec(nsh)
    if (!match) throw new Error(`macro ${name} not found`)
    return match[1]
  }
  // WriteRegStr HKCU "<key>" "<name>" '<value>' or "<value>"
  const writes = [
    ...macro('NSIS_HOOK_POSTINSTALL').matchAll(
      /^\s*WriteRegStr HKCU "([^"]+)" "([^"]*)" (?:'([^']*)'|"([^"]*)")/gm
    )
  ].map(([, key, name, single, double]) => ({ key: expand(key), name, value: single ?? double }))

  const install = writes
    .filter((w) => w.key.endsWith('\\command'))
    .map((w) => {
      const key = w.key.slice(0, -'\\command'.length)
      const label = writes.find((other) => other.key === key && other.name === '')?.value ?? ''
      return { key, label, command: w.value }
    })
  const removed = [
    ...macro('NSIS_HOOK_POSTUNINSTALL').matchAll(/^\s*DeleteRegKey HKCU "([^"]+)"/gm)
  ].map(([, key]) => expand(key))
  return { install, removed }
}

/**
 * Splits a command line as Windows programs do: a backslash is only special before a quote, where
 * `\\` is one backslash and `\"` a quote of the argument itself.
 */
const splitCommandLine = (line: string): string[] => {
  const parts: string[] = []
  let part: string | null = null
  let quoted = false
  for (const [token, slashes, quote] of line.matchAll(/(\\*)(")|\\+|[^\\"]/g)) {
    if (quote) {
      part = (part ?? '') + '\\'.repeat(slashes.length / 2)
      if (slashes.length % 2) part += '"'
      else quoted = !quoted
    } else if (!quoted && /\s/.test(token)) {
      if (part !== null) parts.push(part)
      part = null
    } else part = (part ?? '') + token
  }
  if (part !== null) parts.push(part)
  return parts
}

/**
 * The arguments the app gets for a registry command such as `"$INSTDIR\lume.exe" "%1"`. As
 * Explorer does, `%1`/`%V` become `path` in the text of the command, which is split only then.
 */
export const commandArguments = (command: string, path: string): string[] => {
  return splitCommandLine(command.replace(/%[1V]/g, () => path)).slice(1)
}

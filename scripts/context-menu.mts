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
 * The arguments Windows passes for a registry command such as
 * `"$INSTDIR\lume.exe" "%1"`, with `%1`/`%V` replaced by `path`.
 */
export const commandArguments = (command: string, path: string): string[] => {
  const parts = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map(([, quoted, bare]) => quoted ?? bare)
  return parts.slice(1).map((part) => part.replace(/%[1V]/g, path))
}

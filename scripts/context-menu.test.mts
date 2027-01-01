import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { commandArguments, parseContextMenu } from './context-menu.mts'

const nsh = readFileSync(join(import.meta.dirname, '..', 'src-tauri', 'installer.nsh'), 'utf8')

describe('installer context menu', () => {
  const { install, removed } = parseContextMenu(nsh)

  it('adds "Abrir no Lume" for folders and for the inside of a folder', () => {
    expect(install).toEqual([
      {
        key: 'Software\\Classes\\Directory\\shell\\Lume',
        label: 'Abrir no Lume',
        command: '"$INSTDIR\\${MAINBINARYNAME}.exe" "%1"'
      },
      {
        key: 'Software\\Classes\\Directory\\Background\\shell\\Lume',
        label: 'Abrir no Lume',
        command: '"$INSTDIR\\${MAINBINARYNAME}.exe" "%V"'
      }
    ])
  })

  it('removes every key it adds on uninstall', () => {
    expect(removed.sort()).toEqual(install.map((entry) => entry.key).sort())
  })

  it('passes the folder as one argument, spaces included', () => {
    expect(commandArguments(install[0].command, 'D:\\Fotos de verão')).toEqual([
      'D:\\Fotos de verão'
    ])
    expect(commandArguments(install[1].command, 'C:\\a b')).toEqual(['C:\\a b'])
  })

  it('splits the command after putting the folder in, as Windows does', () => {
    // The backslash of the drive escapes the quote that follows it.
    expect(commandArguments(install[1].command, 'D:\\')).toEqual(['D:"'])
    expect(commandArguments('lume.exe "%V" --x "a\\\\" b', 'D:\\Fotos')).toEqual([
      'D:\\Fotos',
      '--x',
      'a\\',
      'b'
    ])
  })
})

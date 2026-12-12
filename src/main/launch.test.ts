import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { folderForLaunch, pathFromArgv } from './launch'

const cwd = resolve('/trabalho')

describe('pathFromArgv', () => {
  it('reads the first argument after the executable when packaged', () => {
    // Absolute on any system: D:/... would be relative on Linux.
    const folder = resolve(tmpdir(), 'Fotos', 'praia')
    expect(pathFromArgv(['/opt/Lume/lume', folder], false, cwd)).toBe(folder)
  })

  it('skips the script when running through electron', () => {
    expect(pathFromArgv(['electron', 'out/main/index.js', 'fotos'], true, cwd)).toBe(
      resolve(cwd, 'fotos')
    )
    expect(pathFromArgv(['electron', 'out/main/index.js'], true, cwd)).toBeNull()
    // As Playwright starts it: switches before the script.
    expect(
      pathFromArgv(
        ['electron', '--inspect=0', '--remote-debugging-port=0', 'out/main/index.js'],
        true,
        cwd
      )
    ).toBeNull()
  })

  it('ignores switches added by Chromium, Node or test runners', () => {
    expect(
      pathFromArgv(
        [
          'lume.exe',
          '--allow-file-access-from-files',
          '--remote-debugging-port=0',
          '-inspect',
          'fotos com espaço'
        ],
        false,
        cwd
      )
    ).toBe(resolve(cwd, 'fotos com espaço'))
    expect(pathFromArgv(['lume.exe', '--original-process-start-time=1'], false, cwd)).toBeNull()
  })
})

describe('pathFromArgv with URLs', () => {
  it('turns a file:// URL into a path', () => {
    const folder = resolve(tmpdir(), 'fotos de verão')
    expect(pathFromArgv(['lume', pathToFileURL(folder).href], false, cwd)).toBe(folder)
  })

  it('refuses a file URL from another host', () => {
    expect(pathFromArgv(['lume', 'file://servidor/fotos'], false, cwd)).toBe(
      process.platform === 'win32' ? resolve('//servidor/fotos') : null
    )
  })
})

describe('folderForLaunch', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lume-launch-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('opens a folder, or the folder of a photo', async () => {
    writeFileSync(join(dir, 'foto.JPG'), 'x')
    writeFileSync(join(dir, 'notas.txt'), 'x')
    expect(await folderForLaunch(dir)).toBe(dir)
    expect(await folderForLaunch(join(dir, 'foto.JPG'))).toBe(dir)
    expect(await folderForLaunch(join(dir, 'notas.txt'))).toBeNull()
    expect(await folderForLaunch(join(dir, 'nao-existe'))).toBeNull()
  })
})

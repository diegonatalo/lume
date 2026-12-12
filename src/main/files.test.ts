import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hashFile, mapLimit, sha256, writeFileAtomic } from './files'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lume-files-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('hashFile', () => {
  it('gives the SHA-256 of the bytes', async () => {
    writeFileSync(join(dir, 'a'), 'abc')
    expect(await hashFile(join(dir, 'a'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    )
    expect(sha256('abc')).toBe(await hashFile(join(dir, 'a')))
  })
})

describe('writeFileAtomic', () => {
  it('replaces the file and leaves no .tmp', async () => {
    writeFileSync(join(dir, 'm.json'), 'old')
    await writeFileAtomic(join(dir, 'm.json'), 'new')
    expect(readFileSync(join(dir, 'm.json'), 'utf8')).toBe('new')
    expect(readdirSync(dir)).toEqual(['m.json'])
  })

  it('cleans up the .tmp when writing fails', async () => {
    await expect(writeFileAtomic(join(dir, 'missing', 'm.json'), 'x')).rejects.toThrow()
    expect(readdirSync(dir)).toEqual([])
  })
})

describe('mapLimit', () => {
  it('keeps the order and never runs more than the limit at once', async () => {
    let active = 0
    let peak = 0
    const result = await mapLimit([5, 1, 3, 2], 2, async (n) => {
      active++
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, n))
      active--
      return n * 10
    })
    expect(result).toEqual([50, 10, 30, 20])
    expect(peak).toBe(2)
  })
})

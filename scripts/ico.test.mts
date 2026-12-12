import { describe, expect, it } from 'vitest'
import { encodeIco } from './ico.mts'

describe('encodeIco', () => {
  it('writes the header, one entry per image and the PNGs in order', () => {
    const small = Buffer.from('png-16')
    const big = Buffer.from('png-256-bytes')
    const ico = encodeIco([
      { size: 16, png: small },
      { size: 256, png: big }
    ])
    expect(ico.readUInt16LE(2)).toBe(1)
    expect(ico.readUInt16LE(4)).toBe(2)
    // First entry: 16x16, 32 bpp, right after the two entries.
    expect([ico[6], ico[7], ico.readUInt16LE(12)]).toEqual([16, 16, 32])
    expect(ico.readUInt32LE(14)).toBe(small.length)
    expect(ico.readUInt32LE(18)).toBe(6 + 32)
    // 256 is written as 0.
    expect([ico[22], ico[23]]).toEqual([0, 0])
    expect(ico.readUInt32LE(34)).toBe(6 + 32 + small.length)
    expect(ico.subarray(ico.readUInt32LE(34)).toString()).toBe('png-256-bytes')
  })

  it('rejects empty icons and sizes over 256', () => {
    expect(() => encodeIco([])).toThrow()
    expect(() => encodeIco([{ size: 512, png: Buffer.from('x') }])).toThrow()
  })
})

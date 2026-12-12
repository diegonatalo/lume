import { describe, expect, it } from 'vitest'
import { dhashFromPixels, groupSimilar, hammingDistance } from './similar'

const pixels = (f: (x: number, y: number) => number): number[] =>
  Array.from({ length: 72 }, (_, i) => f(i % 9, Math.floor(i / 9)))

describe('dhashFromPixels', () => {
  it('sets a bit where the left pixel is brighter', () => {
    expect(dhashFromPixels(pixels((x) => 255 - x * 10))).toBe('ffffffffffffffff')
    expect(dhashFromPixels(pixels((x) => x * 10))).toBe('0000000000000000')
    expect(dhashFromPixels(pixels((x, y) => (y === 0 && x === 0 ? 200 : 100)))).toBe(
      '8000000000000000'
    )
  })

  it('is the same for a brighter copy', () => {
    const base = pixels((x, y) => (x * 37 + y * 91) % 200)
    expect(dhashFromPixels(base.map((v) => v + 40))).toBe(dhashFromPixels(base))
  })

  it('rejects the wrong number of pixels', () => {
    expect(() => dhashFromPixels([1, 2, 3])).toThrow()
  })
})

describe('hammingDistance', () => {
  it('counts differing bits across both halves', () => {
    expect(hammingDistance('0000000000000000', '0000000000000000')).toBe(0)
    expect(hammingDistance('ffffffffffffffff', '0000000000000000')).toBe(64)
    expect(hammingDistance('8000000000000001', '0000000000000000')).toBe(2)
    expect(hammingDistance('00000000f0000000', '0000000000000000')).toBe(4)
  })
})

describe('groupSimilar', () => {
  it('numbers groups in order and leaves loners out', () => {
    const a = '0000000000000000'
    const nearA = '0000000000000007' // 3 bits
    const b = 'ffffffffffffffff'
    const nearB = 'fffffffffffffff0' // 4 bits
    expect(groupSimilar([b, a, null, nearB, 'ff00ff00ff00ff00', nearA])).toEqual([
      1,
      2,
      null,
      1,
      null,
      2
    ])
  })

  it('joins chains even when the ends are far apart', () => {
    const chain = ['0000000000000000', '00000000000000ff', '000000000000ffff']
    expect(hammingDistance(chain[0], chain[2])).toBe(16)
    expect(groupSimilar(chain)).toEqual([1, 1, 1])
  })

  it('respects the threshold', () => {
    expect(groupSimilar(['0000000000000000', '00000000000007ff'], 10)).toEqual([null, null])
    expect(groupSimilar(['0000000000000000', '00000000000003ff'], 10)).toEqual([1, 1])
  })
})

import { describe, expect, it } from 'vitest'
import { groupSimilar, hammingDistance } from './similar'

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

  it('joins exactly the pairs within the threshold, whatever the bits', () => {
    let seed = 7
    const next = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0)
    const word = (n: number): string => (n >>> 0).toString(16).padStart(8, '0')
    // Pairs a few bits apart (up to 16 changed), in both halves and with the top bits set.
    const pairs = Array.from({ length: 300 }, () => {
      const [a0, a1] = [next(), next()]
      const [m0, m1] = [next() & next() & next(), next() & next() & next()]
      return [word(a0) + word(a1), word(a0 ^ m0) + word(a1 ^ m1)] as const
    })
    const close = pairs.map(([a, b]) => {
      const bits = (BigInt(`0x${a}`) ^ BigInt(`0x${b}`)).toString(2).replaceAll('0', '').length
      return bits <= 10
    })
    expect(new Set(close).size).toBe(2)
    expect(pairs.map((pair) => groupSimilar(pair)[0] === 1)).toEqual(close)
    expect(groupSimilar([null, ...pairs.find((_, i) => close[i])!])).toEqual([null, 1, 1])
  })
})

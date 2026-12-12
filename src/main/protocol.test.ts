import { describe, expect, it } from 'vitest'
import { parseImageUrl } from './protocol'

const hash = 'a'.repeat(64)

describe('parseImageUrl', () => {
  it('reads thumbnail, before and after URLs', () => {
    expect(parseImageUrl(`lume://thumb/${hash}`)).toEqual({ kind: 'thumb', hash })
    expect(parseImageUrl(`lume://before/${hash}`)).toEqual({ kind: 'before', hash })
    expect(parseImageUrl(`lume://after/${hash}/dark-aesthetic`)).toEqual({
      kind: 'after',
      hash,
      presetId: 'dark-aesthetic'
    })
  })

  it.each([
    'file:///C:/Windows/win.ini',
    `lume://thumb/${hash}/extra`,
    'lume://thumb/../../secret',
    `lume://other/${hash}`,
    'lume://thumb/ABC',
    `lume://after/${hash}`,
    'not a url'
  ])('rejects %s', (url) => {
    expect(parseImageUrl(url)).toBeNull()
  })
})

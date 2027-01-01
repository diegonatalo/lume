import { describe, expect, it } from 'vitest'
import type { JobSummary } from '../../../shared/jobs'
import { cloudOnlyText, countLabel, joinList, sizeText, summaryText } from './summary'

const base: JobSummary = {
  jobId: 'x',
  folder: '/f',
  outputName: 'dark-aesthetic',
  rendered: 0,
  copied: 0,
  skipped: 0,
  failed: [],
  canceled: false,
  remaining: 0
}

describe('sizeText', () => {
  it('rounds to what fits a glance', () => {
    expect([400_000, 1_240_000, 340_400_000].map(sizeText)).toEqual([
      'menos de 1 MB',
      '1,2 MB',
      '340 MB'
    ])
  })
})

describe('summaryText', () => {
  it('lists edited, copied and skipped photos', () => {
    expect(summaryText({ ...base, rendered: 20, copied: 1, skipped: 3 })).toBe(
      'Pronto: 20 fotos editadas, 1 duplicada copiada e 3 puladas (já estavam prontas).'
    )
  })

  it('says when nothing had to be redone', () => {
    expect(summaryText({ ...base, skipped: 1 })).toBe(
      'Pronto: 0 fotos editadas e 1 pulada (já estava pronta).'
    )
  })

  it('reports cancels and failures', () => {
    expect(
      summaryText({
        ...base,
        rendered: 1,
        canceled: true,
        remaining: 4,
        failed: [{ name: 'a', message: 'm' }]
      })
    ).toBe('Cancelado: 1 foto editada e 1 com erro. 4 ficaram para depois.')
  })
})

describe('cloudOnlyText', () => {
  it('pluralizes', () => {
    expect(cloudOnlyText(1)).toMatch(/^1 foto está só na nuvem .* baixe-a .* ela entra na lista\.$/)
    expect(cloudOnlyText(3)).toMatch(
      /^3 fotos estão só na nuvem .* baixe-as .* elas entram na lista\.$/
    )
  })
})

describe('joinList', () => {
  it('joins in Portuguese', () => {
    expect(joinList([])).toBe('')
    expect(joinList(['a'])).toBe('a')
    expect(joinList(['a', 'b', 'c'])).toBe('a, b e c')
  })
})

describe('countLabel', () => {
  it('pluralizes', () => {
    expect(countLabel(1, 1)).toBe('1 foto · 1 selecionada')
    expect(countLabel(24, 0)).toBe('24 fotos · 0 selecionadas')
  })
})

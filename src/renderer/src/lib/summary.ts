import type { JobSummary } from '../../../shared/jobs'

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** One sentence for the status region at the end of a run. */
export const summaryText = (s: JobSummary): string => {
  const parts: string[] = []
  parts.push(plural(s.rendered, 'foto editada', 'fotos editadas'))
  if (s.copied > 0) parts.push(plural(s.copied, 'duplicada copiada', 'duplicadas copiadas'))
  if (s.skipped > 0)
    parts.push(plural(s.skipped, 'pulada (já estava pronta)', 'puladas (já estavam prontas)'))
  if (s.failed.length > 0) parts.push(plural(s.failed.length, 'com erro', 'com erro'))
  const head = s.canceled ? 'Cancelado' : 'Pronto'
  const tail =
    s.canceled && s.remaining > 0 ? ` ${plural(s.remaining, 'ficou', 'ficaram')} para depois.` : ''
  return `${head}: ${joinList(parts)}.${tail}`
}

/** "a", "a e b", "a, b e c" */
export const joinList = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

export const countLabel = (total: number, selected: number): string =>
  `${plural(total, 'foto', 'fotos')} · ${plural(selected, 'selecionada', 'selecionadas')}`

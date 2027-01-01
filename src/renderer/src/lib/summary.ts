import type { FolderReading } from '../../../shared/ipc'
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

/** For the photos of the folder that could not be opened. */
export const unreadableText = (count: number): string =>
  count === 1
    ? '1 foto não pôde ser lida e ficou fora da lista. Se ela estiver em uso por outro programa, feche-o e abra a pasta de novo.'
    : `${count} fotos não puderam ser lidas e ficaram fora da lista. Se elas estiverem em uso por outro programa, feche-o e abra a pasta de novo.`

/** For the photos that would have to be downloaded. */
export const cloudOnlyText = (count: number): string =>
  count === 1
    ? '1 foto está só na nuvem e ficou fora da lista: o Lume não baixa nada sozinho. Para usá-la, baixe-a pelo Explorador de Arquivos, e ela entra na lista.'
    : `${count} fotos estão só na nuvem e ficaram fora da lista: o Lume não baixa nada sozinho. Para usá-las, baixe-as pelo Explorador de Arquivos, e elas entram na lista.`

/** The folder being opened, or that the person canceled the last one. */
export type Reading = (FolderReading & { canceling?: boolean }) | 'canceled' | null

export const readingText = (reading: Reading): string => {
  if (reading === null) return ''
  if (reading === 'canceled') return 'Leitura cancelada.'
  return reading.canceling ? 'Cancelando…' : `Lendo as fotos da pasta “${reading.name}”…`
}

/** "1,2 MB", "340 MB" */
export const sizeText = (bytes: number): string => {
  const megabytes = bytes / 1_000_000
  if (megabytes < 1) return 'menos de 1 MB'
  const digits = megabytes < 10 ? 1 : 0
  return `${megabytes.toLocaleString('pt-BR', { maximumFractionDigits: digits })} MB`
}

/** "a", "a e b", "a, b e c" */
export const joinList = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

export const countLabel = (total: number, selected: number): string =>
  `${plural(total, 'foto', 'fotos')} · ${plural(selected, 'selecionada', 'selecionadas')}`

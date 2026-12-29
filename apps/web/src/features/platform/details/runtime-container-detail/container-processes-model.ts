import type { PlatformContainerProcesses } from '@/shared/contracts/platform'

/** The columns that Rebroid names. The rest keep the heading that `ps` gave them. */
const knownTitles = {
  command: ['COMMAND', 'CMD', 'ARGS'],
  pid: ['PID'],
  parent: ['PPID'],
  user: ['USER', 'UID'],
  cpu: ['%CPU'],
  memory: ['%MEM'],
  elapsed: ['ELAPSED']
} as const

export type ProcessField = keyof typeof knownTitles

export type ProcessColumn = { id: string; title: string; field: ProcessField | null; index: number }

const fieldOf = (title: string) =>
  (Object.keys(knownTitles) as ProcessField[]).find(field =>
    (knownTitles[field] as readonly string[]).includes(title.toUpperCase())
  ) ?? null

const order: ProcessField[] = ['command', 'pid', 'parent', 'user', 'cpu', 'memory', 'elapsed']

/** The columns of the host's `ps`, with the ones Rebroid knows first and in its own order. */
export const processColumns = (titles: readonly string[]): ProcessColumn[] => {
  const columns = titles.map((title, index) => {
    const field = fieldOf(title)
    return { id: field ?? title, title, field, index }
  })
  const rank = ({ field }: ProcessColumn) => (field ? order.indexOf(field) : order.length)
  return columns.toSorted((left, right) => rank(left) - rank(right))
}

/** Seconds of the elapsed time that `ps` writes as `[[days-]hours:]minutes:seconds`, or null for anything else. */
export const elapsedSeconds = (value: string) => {
  const match = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(value.trim())
  if (!match) return null
  const [days, hours, minutes, seconds] = match.slice(1).map(part => Number(part ?? 0))
  return days * 86_400 + hours * 3_600 + minutes * 60 + seconds
}

/** The value a column sorts by. */
export const processSortValue = (field: ProcessField | null, value: string): string | number => {
  if (field === 'elapsed') return elapsedSeconds(value) ?? -1
  if (field === 'pid' || field === 'parent' || field === 'cpu' || field === 'memory') {
    const number = Number(value)
    return Number.isNaN(number) ? -1 : number
  }
  return value
}

export type ProcessRow = { id: string; values: string[] }

/** The processes with a key that lasts as long as each of them. */
export const processRows = ({ titles, processes }: PlatformContainerProcesses): ProcessRow[] => {
  const pid = titles.findIndex(title => fieldOf(title) === 'pid')
  return processes.map((values, index) => ({ id: values[pid] ?? String(index), values }))
}

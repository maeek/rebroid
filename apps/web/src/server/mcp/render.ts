import { cutText } from '@rebroid/core/text/cut-text'
import { machineIdIn } from './machine-id'

/**
 * Writes answers for a model in few tokens: an object as `key: value`, a list as one header and a line for each item,
 * and a text with several lines below its key.
 *
 * What a machine or another person wrote can be in any value, so it must not look like a part of the answer. A value
 * keeps to its line and is quoted where it holds a separator, and the lines of a text are always further in than the
 * key they belong to. Only an answer itself starts a line with `[`.
 */

type Fields = Record<string, unknown>

export type Writing = {
  /** Numbers as they are, in place of sizes in units and rounded values. */
  exact?: boolean
  /** Names what was asked for and has no value, which is left out otherwise. */
  namesEmpty?: boolean
  /** How long a text with several lines may be, and one in a line of a short answer. */
  longestText?: number
  longestInLine?: number
}

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const isEmpty = (value: unknown): boolean => {
  if (value === null || value === undefined || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  return isObject(value) && Object.values(value).every(isEmpty)
}

const lineBreak = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/
const lineBreaks = new RegExp(lineBreak, 'g')
const escape = String.fromCharCode(27)
// Colors, cursor moves and titles of a terminal.
const terminalCodes = new RegExp(
  `${escape}(?:\\[[0-?]*[ -/]*[@-~]|\\][^\\x07${escape}]*(?:\\x07|${escape}\\\\)?|[@-Z\\\\-_])`,
  'g'
)

/** Without what a terminal acts on and nobody reads. */
const printable = (text: string) =>
  text
    .replace(terminalCodes, '')
    .replace(/\p{Cc}/gu, control => (control === '\t' || lineBreak.test(control) ? control : ''))
export const linesOf = (text: string) => printable(text).split(lineBreak)
/** A text in one line, for a sentence that holds something of a machine. */
export const oneLine = (text: string) => printable(text).replace(lineBreaks, ' ')
/** A name as a reader sees it. Two that only differ in what nobody sees are the same to it. */
export const asRead = (name: string) =>
  oneLine(name)
    .replace(/\p{Cf}/gu, '')
    .trim()
export const indented = (lines: readonly string[]) => lines.map(line => ` ${line}`)

const json = (value: unknown) =>
  JSON.stringify(value).replace(
    /[\u007F-\u009F\u2028\u2029]/g,
    code => `\\u${code.charCodeAt(0).toString(16).padStart(4, '0')}`
  )

/** Quotes what could be read as more than one value, or as a line of the answer. */
const quoted = (value: string, separators: RegExp) => {
  const text = printable(value)
  return separators.test(text) || lineBreak.test(text) || /^(?:[\s["{]|All: )|\s$/.test(text) ? json(text) : text
}

const keyOf = (key: string) => (/^[\w.$@/-]+$/.test(key) ? key : json(key))

const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
/** A size that is not exactly that is marked, because somebody may send it back as the size of a disk. */
const readableSize = (bytes: number) => {
  let size = bytes
  let unit = 0
  while (Math.abs(size) >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  const shown = Number(size.toFixed(Math.max(2 - Math.trunc(Math.log10(Math.abs(size) || 1)), 0)))
  return `${shown === size ? '' : '~'}${shown} ${units[unit]}`
}

const numberAt = (key: string, value: number, { exact }: Writing) => {
  // Nobody reads milliseconds since 1970, not even where a value has to be exact.
  if (/AtMs$/.test(key) && value > 0 && value < 8.64e15)
    return new Date(value).toISOString().replace(exact ? '.000Z' : /\.\d+Z$/, 'Z')
  if (exact) return String(value)
  if (/bytes$/i.test(key)) return readableSize(value)
  if (/BytesPerSecond$/.test(key)) return `${readableSize(value)}/s`
  if (/Kib$/i.test(key)) return readableSize(value * 1024)
  return String(Number(Math.abs(value) < 1 ? value.toPrecision(3) : value.toFixed(2)))
}

/** How many values of a list a short answer shows in one line. */
const mostInLine = 12

/** What is left out is counted outside of the quotes, where no value can write. */
const textAt = (text: string, separators: RegExp, { exact, longestInLine = 1_000 }: Writing) => {
  if (exact || text.length <= longestInLine) return quoted(text, separators)
  const start = cutText(text, longestInLine)
  return `${json(start)}…+${text.length - start.length} characters`
}

const isNumbers = (list: readonly unknown[]): list is (number | null)[] =>
  list.every(item => typeof item === 'number' || item === null)

/** Numbers that go up by one, such as the CPUs of a pin, as `0-7`. Nothing for a list that is no set. */
const rangesOf = (list: readonly (number | null)[]) => {
  const ranges: [number, number][] = []
  for (const item of list) {
    const last = ranges.at(-1)
    if (item === null || !Number.isInteger(item) || (last && item <= last[1])) return undefined
    if (last && item === last[1] + 1) last[1] = item
    else ranges.push([item, item])
  }
  return ranges.map(([from, to]) => (from === to ? String(from) : `${from}-${to}`))
}

/** A set of numbers, or a history in a few words: nobody reads hundreds of measurements. */
const numbersAt = (key: string, list: readonly (number | null)[], writing: Writing) => {
  const ranges = rangesOf(list)
  if (ranges && ranges.length <= mostInLine) return ranges.join(', ')
  const known = list.filter(item => item !== null)
  if (known.length === 0) return `none of ${list.length}`
  const [low, high, newest] = [Math.min(...known), Math.max(...known), known.at(-1)!].map(item =>
    numberAt(key, item, writing)
  )
  return `min ${low}, max ${high}, newest ${newest} (${list.length} values)`
}

/** A value in one line. */
const inLine = (key: string, value: unknown, writing: Writing, separators = /(?!)/): string => {
  if (isEmpty(value)) return writing.namesEmpty ? 'none' : ''
  if (typeof value === 'number') return numberAt(key, value, writing)
  if (typeof value === 'string') return textAt(value, separators, writing)
  if (Array.isArray(value)) {
    if (!writing.exact && value.length > mostInLine && isNumbers(value)) return numbersAt(key, value, writing)
    const shown = writing.exact ? value : value.slice(0, mostInLine)
    const items = shown.map(item => {
      const fields = isObject(item) ? Object.entries(item) : [[key, item] as const]
      // One field needs no name, but its own says the unit.
      const [[name, only]] = fields.length === 1 ? fields : [[key, item] as const]
      return isObject(only) ? json(item) : inLine(name, only, writing, /[,|"]/)
    })
    const more = value.length - shown.length
    return [...items, ...(more > 0 ? [`+${more} more`] : [])].join(', ')
  }
  return isObject(value) ? json(value) : String(value)
}

/** Without what has no value, without the milliseconds of dates, and with the one id of each machine. */
export const tidy = (value: unknown): unknown => {
  if (typeof value === 'string')
    return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z$/.test(value) ? value.replace(/\.\d+Z$/, 'Z') : value
  if (Array.isArray(value)) return value.map(tidy)
  if (!isObject(value)) return value
  return (
    machineIdIn(value) ??
    Object.fromEntries(
      Object.entries(value).flatMap(([key, child]) => (isEmpty(child) ? [] : [[key, tidy(child)] as const]))
    )
  )
}

/** Dotted paths by their first part. None means the whole value. The keys of a label have dots themselves. */
const byHead = (paths: readonly string[], value: Fields) => {
  const heads = new Map<string, string[] | null>()
  for (const asked of paths) {
    const path = asked.replace(/^"(.*)"$/, '$1')
    const dot = Object.hasOwn(value, path) ? -1 : path.indexOf('.')
    const head = dot < 0 ? path : path.slice(0, dot)
    const known = heads.get(head)
    if (dot < 0) heads.set(head, null)
    else if (known !== null) heads.set(head, [...(known ?? []), path.slice(dot + 1)])
  }
  return heads
}

/** Only these fields, in this order. A field that is missing stays as one without a value. */
export const pick = (value: unknown, paths: readonly string[]): unknown => {
  if (Array.isArray(value)) return value.map(item => pick(item, paths))
  if (!isObject(value)) return value
  return Object.fromEntries(
    Array.from(byHead(paths, value), ([head, rest]) => [head, rest ? pick(value[head], rest) : value[head]])
  )
}

/** The names of the fields that have a value and that `paths` leaves out. */
export const leftOut = (value: unknown, paths: readonly string[]): string[] => {
  if (Array.isArray(value)) return [...new Set(value.flatMap(item => leftOut(item, paths)))]
  if (!isObject(value)) return []
  const heads = byHead(paths, value)
  return Object.entries(value).flatMap(([key, child]) => {
    const rest = heads.get(key)
    if (rest === null || isEmpty(child)) return []
    return rest ? leftOut(child, rest).map(name => `${keyOf(key)}.${name}`) : [keyOf(key)]
  })
}

const flat = (value: Fields, prefix = ''): [string, unknown][] =>
  Object.entries(value).flatMap(([key, child]): [string, unknown][] => {
    const name = prefix + keyOf(key)
    return isObject(child) && !isEmpty(child) ? flat(child, `${name}.`) : [[name, child]]
  })

const cells = /[|"]/

/** From this many lines on, what is the same in all of them is told once. */
const fewestToShare = 3

/**
 * One header and a line for each item, below what is the same for all. A list of plain values has no header. The lines
 * of the items come last, one for each.
 */
export const table = (items: readonly unknown[], how: Writing = {}): string[] => {
  const writing = { longestInLine: 300, ...how }
  if (items.every(item => !isObject(item)))
    return items.map(item =>
      (Array.isArray(item) ? item : [item]).map(cell => inLine('', cell, writing, cells)).join(' | ')
    )
  const rows = items.map(item => new Map(isObject(item) ? flat(item) : [['value', item]]))
  const columns = [...new Set(rows.flatMap(row => [...row.keys()]))].flatMap(name => {
    if (!writing.namesEmpty && rows.every(row => isEmpty(row.get(name)))) return []
    const values = rows.map(row => inLine(name, row.get(name), writing, cells))
    return [{ name, values, isShared: rows.length >= fewestToShare && new Set(values).size === 1 }]
  })
  const own = columns.filter(({ isShared }) => !isShared)
  const shared = own.length > 0 ? columns.filter(({ isShared }) => isShared) : []
  const shown = own.length > 0 ? own : columns
  return [
    ...(shared.length > 0 ? [`All: ${shared.map(({ name, values }) => `${name}: ${values[0]}`).join(' | ')}`] : []),
    shown.map(({ name }) => name).join(' | '),
    ...rows.map((_, index) => shown.map(({ values }) => values[index]).join(' | '))
  ]
}

const textBelow = (text: string, { longestText = 4_000 }: Writing) => {
  const shown = cutText(text, longestText)
  const left = text.length - shown.length
  return [...indented(linesOf(shown)), ...(left > 0 ? [`[${left} more characters are left out.]`] : [])]
}

const entry = (name: string, value: unknown, writing: Writing): string[] => {
  if (isEmpty(value)) return writing.namesEmpty ? [`${name}: none`] : []
  if (isObject(value)) return flat(value, `${name}.`).flatMap(([path, child]) => entry(path, child, writing))
  if (Array.isArray(value) && value.some(item => typeof item === 'object' && item !== null))
    return [`${name} (${value.length}):`, ...indented(table(value, writing))]
  if (typeof value === 'string' && lineBreak.test(value.trimEnd())) return [`${name}:`, ...textBelow(value, writing)]
  return [`${name}: ${inLine(name, typeof value === 'string' ? value.trimEnd() : value, writing)}`]
}

/** An object as `key: value`, with a list of objects in it as a table and a long text below its key. */
export const record = (value: Fields, writing: Writing = {}): string[] =>
  Object.entries(value).flatMap(([key, child]) => entry(keyOf(key), child, writing))

/** Something that the answer itself says. No value can start a line like this. */
export const note = (words: string) => `[${words}]`

/** As many of the first lines as fit. */
export const fitting = (lines: readonly string[], longest: number) => {
  let length = 0
  const end = lines.findIndex(line => (length += line.length + 1) > longest)
  return end < 0 ? lines.length : end
}

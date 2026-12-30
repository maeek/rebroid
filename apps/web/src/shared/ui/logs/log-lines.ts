import { parseLogLine, parseLogOutput, type LogSegment } from './ansi-log-output'
import { parseStructuredLogLine, type LogSeverity, type StructuredLogLine } from './structured-log-line'

export type LogStream = 'stdout' | 'stderr'

/** A line that arrives with its stream and the time the source recorded it. */
export type LogsConsoleLine = {
  text: string
  stream?: LogStream
  timestamp?: string | null
  /** The line already read as a structured record, or null when it is not one; read here when absent. */
  record?: StructuredLogLine | null
}

export type ConsoleLine = {
  /** Position in the full log, kept when filters hide other lines. */
  number: number
  segments: LogSegment[]
  text: string
  stream?: LogStream
  timestamp: string | null
  /** The process a structured line names, such as `orchestrator` or `web`. */
  source?: string
  severity?: LogSeverity
}

const plainText = (segments: LogSegment[]) => segments.map(segment => segment.content).join('')

const terminalColor = (token: string) => ({ color: `hsl(var(--${token}))` })

const severityStyles: Record<LogSeverity, LogSegment['style']> = {
  trace: terminalColor('terminal-subtle'),
  debug: terminalColor('terminal-subtle'),
  info: terminalColor('terminal-info'),
  warn: terminalColor('terminal-warning'),
  error: { ...terminalColor('terminal-danger'), fontWeight: 'bold' },
  fatal: { ...terminalColor('terminal-danger'), fontWeight: 'bold' }
}

/** Long service names are cut so one cannot push every message off screen. */
const maxSourceWidth = 16
const severityWidth = 5

/** A line as read, with its ANSI styles when it came from raw output. */
type ReadLine = {
  text: string
  segments?: LogSegment[]
  stream?: LogStream
  timestamp: string | null
  record?: StructuredLogLine | null
}

/** A structured line as `source LEVEL message fields`, each part padded so the columns line up. */
const structuredLine = (
  line: ReadLine,
  record: StructuredLogLine,
  number: number,
  sourceWidth: number
): ConsoleLine => {
  const segments: LogSegment[] = []
  if (sourceWidth > 0) {
    const source = (record.service ?? '').slice(0, maxSourceWidth).padEnd(sourceWidth)
    segments.push({ content: `${source} `, style: terminalColor('terminal-source') })
  }
  const level = record.severity ?? 'info'
  segments.push({ content: `${level.toUpperCase().padEnd(severityWidth)} `, style: severityStyles[level] })
  segments.push(...parseLogLine(record.message))
  if (record.fields) segments.push({ content: `  ${record.fields}`, style: terminalColor('terminal-muted') })
  return {
    number,
    segments,
    text: plainText(segments),
    stream: line.stream,
    timestamp: line.timestamp ?? record.time ?? null,
    source: record.service,
    severity: record.severity
  }
}

const readLines = (log?: { output?: string; entries?: LogsConsoleLine[] }): ReadLine[] => {
  if (log?.entries) {
    return log.entries.map(entry => ({
      text: entry.text,
      stream: entry.stream,
      timestamp: entry.timestamp ?? null,
      record: entry.record
    }))
  }
  return parseLogOutput(log?.output ?? '').lines.map(segments => ({
    text: plainText(segments),
    segments,
    timestamp: null
  }))
}

/** Lines with their stream and time; Pino-shaped JSON lines are shown as `source LEVEL message fields`. */
export const toConsoleLines = (log?: { output?: string; entries?: LogsConsoleLine[] }): ConsoleLine[] => {
  const lines = readLines(log)
  const records = lines.map(line =>
    line.record === undefined ? parseStructuredLogLine(line.text) : (line.record ?? undefined)
  )
  const sourceWidth = Math.min(
    maxSourceWidth,
    records.reduce((width, record) => Math.max(width, record?.service?.length ?? 0), 0)
  )
  return lines.map((line, index) => {
    const record = records[index]
    if (record) return structuredLine(line, record, index + 1, sourceWidth)
    const segments = line.segments ?? parseLogLine(line.text)
    return { number: index + 1, segments, text: plainText(segments), stream: line.stream, timestamp: line.timestamp }
  })
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0')

const dayFormats = new Map<string | undefined, Intl.DateTimeFormat>()

/** Kept for each language: making one takes far longer than using it, and a log asks for every line. */
const dayFormat = (locale: string | undefined) => {
  let format = dayFormats.get(locale)
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
    dayFormats.set(locale, format)
  }
  return format
}

/** Local time with milliseconds, and the date only when it is not the reference day, written in `locale`. */
export const formatLogTime = (timestamp: string, reference: Date, locale?: string) => {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return timestamp
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  const time = `${clock}.${pad(date.getMilliseconds(), 3)}`
  if (date.toDateString() === reference.toDateString()) return time
  return `${dayFormat(locale).format(date)} ${time}`
}

export const lineToText = (line: ConsoleLine, timestamps: boolean) =>
  timestamps && line.timestamp ? `${line.timestamp} ${line.text}` : line.text

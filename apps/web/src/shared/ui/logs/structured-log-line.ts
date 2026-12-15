const logSeverities = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const

export type LogSeverity = (typeof logSeverities)[number]

/** A Pino-shaped JSON line, read for display. */
export type StructuredLogLine = {
  service?: string
  severity?: LogSeverity
  message: string
  /** The remaining fields as `key=value` pairs, nested objects flattened to dotted keys. */
  fields: string
  /** When the record says it was written, for logs that arrive without timestamps. */
  time?: string
}

// Shown in their own places, or noise in a container's log: the container already names the host.
const shownKeys = new Set(['level', 'time', 'timestamp', 'msg', 'message', 'service', 'pid', 'hostname', 'v'])

const severityLabels: Record<string, LogSeverity> = {
  trace: 'trace',
  verbose: 'trace',
  debug: 'debug',
  info: 'info',
  log: 'info',
  notice: 'info',
  warn: 'warn',
  warning: 'warn',
  error: 'error',
  fatal: 'fatal',
  critical: 'fatal'
}

/** Pino's numbers (10 trace … 60 fatal), or a level name in any case. */
const readSeverity = (level: unknown): LogSeverity | undefined => {
  if (typeof level === 'number' && Number.isFinite(level)) {
    const index = Math.min(Math.max(Math.floor(level / 10) - 1, 0), logSeverities.length - 1)
    return logSeverities[index]
  }
  if (typeof level === 'string') return severityLabels[level.trim().toLowerCase()]
  return undefined
}

const readTime = (value: unknown) => {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Bare when it reads unambiguously after `=`, otherwise quoted as JSON. */
const formatValue = (value: unknown) => {
  if (typeof value === 'string') return /^[^\s"=]+$/.test(value) ? value : JSON.stringify(value)
  if (value === undefined) return 'undefined'
  return JSON.stringify(value)
}

const flatten = (entry: Record<string, unknown>, prefix = ''): string[] =>
  Object.entries(entry).flatMap(([key, value]) => {
    const name = `${prefix}${key}`
    if (isRecord(value) && Object.keys(value).length > 0) return flatten(value, `${name}.`)
    return [`${name}=${formatValue(value)}`]
  })

/** A Pino-shaped JSON line with its own fields kept apart from the ones every line has. */
export type LogRecord = Omit<StructuredLogLine, 'fields'> & {
  /** Every field except level, time, message, service and process noise, as written. */
  fields: Record<string, unknown>
}

/**
 * Reads one line as a structured log record: a JSON object with a recognised `level` or a string
 * `msg`/`message`. Any other line, JSON or not, is left as text.
 */
export const parseLogRecord = (text: string): LogRecord | undefined => {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return undefined
  let entry: unknown
  try {
    entry = JSON.parse(trimmed)
  } catch {
    return undefined
  }
  if (!isRecord(entry)) return undefined
  const severity = readSeverity(entry.level)
  const rawMessage = entry.msg ?? entry.message
  if (!severity && typeof rawMessage !== 'string') return undefined
  let message = ''
  if (typeof rawMessage === 'string') message = rawMessage
  else if (rawMessage !== undefined) message = JSON.stringify(rawMessage)
  return {
    service: typeof entry.service === 'string' && entry.service.trim() ? entry.service.trim() : undefined,
    severity,
    message,
    fields: Object.fromEntries(Object.entries(entry).filter(([key]) => !shownKeys.has(key))),
    time: readTime(entry.time ?? entry.timestamp)
  }
}

/** A structured line for the console, its fields flattened to `key=value` pairs. */
export const parseStructuredLogLine = (text: string): StructuredLogLine | undefined => {
  const record = parseLogRecord(text)
  return record && toStructuredLogLine(record)
}

/** A record already read with `parseLogRecord`, its fields flattened for the console. */
export const toStructuredLogLine = (record: LogRecord): StructuredLogLine => ({
  ...record,
  fields: flatten(record.fields).join(' ')
})

/** The fields as `key=value` pairs, nested objects flattened to dotted keys. */
export const formatLogFields = (fields: Record<string, unknown>) => flatten(fields).join(' ')

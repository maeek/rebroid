import { logLevelIncludes, parseLogLevel, type LogLevel } from '@rebroid/core/logging/log-level'
import { formatLogLine } from '@rebroid/core/logging/log-line'
import 'server-only'

type LogFields = Record<string, unknown>

const sensitiveKey = /(authorization|cookie|password|secret|token)/i

const runtime = globalThis as typeof globalThis & { rebroidLogLevel?: LogLevel }

/** The level this process writes at: REBROID_LOG_LEVEL until the orchestrator reports the saved one. */
export const currentLogLevel = () => (runtime.rebroidLogLevel ??= parseLogLevel(process.env.REBROID_LOG_LEVEL))

export const setLogLevel = (level: LogLevel) => {
  runtime.rebroidLogLevel = level
}

const redact = (fields: LogFields) =>
  Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, sensitiveKey.test(key) ? '[redacted]' : value]))

/** One line in the format every Rebroid process writes; fields cannot replace its own keys. */
const writeLog = (level: LogLevel, event: string, fields: LogFields = {}) => {
  if (!logLevelIncludes(currentLogLevel(), level)) return
  const entry = formatLogLine(level, 'web', event, redact(fields))
  if (level === 'error') {
    console.error(entry)
    return
  }
  if (level === 'warn') {
    console.warn(entry)
    return
  }
  process.stdout.write(`${entry}\n`)
}

export const logger = {
  debug: (event: string, fields?: LogFields) => writeLog('debug', event, fields),
  info: (event: string, fields?: LogFields) => writeLog('info', event, fields),
  warn: (event: string, fields?: LogFields) => writeLog('warn', event, fields),
  error: (event: string, fields?: LogFields) => writeLog('error', event, fields)
}

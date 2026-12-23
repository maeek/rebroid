import {
  parseLogRecord,
  toStructuredLogLine,
  type LogRecord,
  type LogSeverity,
  type StructuredLogLine
} from '@/shared/ui/logs/structured-log-line'
import type {
  ServiceLogComponent,
  ServiceLogEntry,
  ServiceLogs,
  ServiceLogSource
} from '@/shared/contracts/service-logs'
import type { LogsConsoleLine } from '@/shared/ui/logs/log-lines'
import type { AdjustableLogService, LogLevel } from '@rebroid/core/logging/log-level'

export type LogService =
  AdjustableLogService | 'edge' | 'ocr-sidecar' | 'stream-relay' | 'firewall-agent' | 'egress-adapter'

/** How an administrator changes a service's level, if at all. */
type LogLevelControl =
  /** Each level's summary says what the service adds there, from what it writes at that level. */
  | 'runtime'
  /** Read from REBROID_LOG_LEVEL when the container starts. */
  | 'startup'
  /** The service writes one fixed set of levels. */
  | 'fixed'

export type LogServiceInfo = {
  service: LogService
  /** The container whose Docker log holds its lines. */
  component: ServiceLogComponent
  control: LogLevelControl
}

/** Every Rebroid service that writes diagnostic logs: those that change at runtime first. */
export const logServices: readonly LogServiceInfo[] = [
  { service: 'orchestrator', component: 'rebroid', control: 'runtime' },
  { service: 'web', component: 'rebroid', control: 'runtime' },
  { service: 'display-sidecar', component: 'display-sidecar', control: 'runtime' },
  { service: 'external-adb', component: 'external-adb', control: 'runtime' },
  { service: 'edge', component: 'rebroid', control: 'startup' },
  { service: 'ocr-sidecar', component: 'ocr-sidecar', control: 'startup' },
  { service: 'stream-relay', component: 'stream-relay', control: 'startup' },
  { service: 'firewall-agent', component: 'firewall-agent', control: 'fixed' },
  { service: 'egress-adapter', component: 'egress-adapter', control: 'fixed' }
]

/** Levels an administrator can choose, quietest first. */
export const logLevels = ['error', 'warn', 'info', 'debug'] as const satisfies readonly LogLevel[]

/** Which of the deployment's containers a service's lines come from; absent until logs are read. */
export type LogServicePresence = 'running' | 'stopped' | 'missing'

export const logServicePresence = (
  info: LogServiceInfo,
  sources: readonly ServiceLogSource[] | undefined
): LogServicePresence | undefined => {
  if (!sources?.length) return undefined
  const containers = sources.filter(source => source.component === info.component)
  if (containers.length === 0) return 'missing'
  return containers.some(source => source.state === 'running') ? 'running' : 'stopped'
}

/** The rebroid container holds three services; each line names its own. */
const sharedContainerServices = new Set<string>(['orchestrator', 'web', 'edge'])

const serviceFor = (component: ServiceLogComponent, named: string | undefined): LogService | null => {
  if (component !== 'rebroid') return component
  return named && sharedContainerServices.has(named) ? (named as LogService) : null
}

export type LogEntryView = {
  id: string
  source: ServiceLogSource | undefined
  /** Null for a line the container wrote outside a service's logger, such as a crash before it started. */
  service: LogService | null
  severity: LogSeverity | null
  /** When the service wrote it, else when Docker received it. */
  time: string | null
  message: string
  fields: Record<string, unknown>
  stream: ServiceLogEntry['stream']
  structured: boolean
  raw: string
  /** The line read as a structured record, for the text view. */
  record: LogRecord | undefined
}

/** Entries from the previous read by id, so a refresh reads only the lines it has not seen. */
export type LogEntryViewCache = ReadonlyMap<string, LogEntryView>

const sameSource = (left: ServiceLogSource | undefined, right: ServiceLogSource | undefined) =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.containerName === right.containerName &&
    left.state === right.state &&
    left.available === right.available &&
    left.component === right.component)

/**
 * The entries newest first, each read as a structured record where it is one. Entries already in
 * `previous` are kept as they are, so live updates parse only new lines.
 */
export const toLogEntryViews = (logs: ServiceLogs, previous?: LogEntryViewCache): LogEntryView[] => {
  const sources = new Map(logs.sources.map(source => [source.containerId, source]))
  const seen = new Map<string, number>()
  const views = new Array<LogEntryView>(logs.entries.length)
  for (let index = 0; index < logs.entries.length; index += 1) {
    const entry = logs.entries[index]
    const source = sources.get(entry.containerId)
    const base = `${entry.containerId}|${entry.timestamp ?? ''}|${entry.text.length}`
    const occurrence = seen.get(base) ?? 0
    seen.set(base, occurrence + 1)
    const id = `${base}|${occurrence}`
    const cached = previous?.get(id)
    if (cached && cached.raw === entry.text && cached.stream === entry.stream && sameSource(cached.source, source)) {
      views[logs.entries.length - 1 - index] = cached
      continue
    }
    const record = parseLogRecord(entry.text)
    views[logs.entries.length - 1 - index] = {
      id,
      source,
      service: source ? serviceFor(source.component, record?.service) : null,
      severity: record?.severity ?? null,
      time: record?.time ?? entry.timestamp,
      message: record ? record.message : entry.text,
      fields: record?.fields ?? {},
      stream: entry.stream,
      structured: Boolean(record),
      raw: entry.text,
      record
    }
  }
  return views
}

export const logEntryViewCache = (views: readonly LogEntryView[]): LogEntryViewCache =>
  new Map(views.map(view => [view.id, view]))

const consoleRecords = new WeakMap<LogEntryView, StructuredLogLine | null>()

/** The entry as a text view line, its structured record reused rather than read again. */
export const toConsoleLine = (entry: LogEntryView): LogsConsoleLine => {
  let record = consoleRecords.get(entry)
  if (record === undefined) {
    record = entry.record ? toStructuredLogLine(entry.record) : null
    consoleRecords.set(entry, record)
  }
  return { text: entry.raw, stream: entry.stream ?? undefined, timestamp: entry.time, record }
}

const searchTexts = new WeakMap<LogEntryView, string>()

/** What a search looks in, lower-cased once per entry. */
const searchText = (entry: LogEntryView) => {
  let text = searchTexts.get(entry)
  if (text === undefined) {
    text = `${entry.raw}\n${entry.source?.containerName ?? ''}`.toLocaleLowerCase()
    searchTexts.set(entry, text)
  }
  return text
}

export type LogLevelFilter = 'all' | 'info' | 'warn' | 'error'

const severityRank: Record<LogSeverity, number> = { trace: 0, debug: 1, info: 2, warn: 3, error: 4, fatal: 5 }

const levelFilterRank: Record<Exclude<LogLevelFilter, 'all'>, number> = { info: 2, warn: 3, error: 4 }

export const logLevelFilters = ['all', 'info', 'warn', 'error'] as const satisfies readonly LogLevelFilter[]

export type LogEntryFilters = { service: LogService | 'all'; level: LogLevelFilter; search: string }

export const filterLogEntries = (entries: readonly LogEntryView[], { service, level, search }: LogEntryFilters) => {
  const needle = search.trim().toLocaleLowerCase()
  return entries.filter(entry => {
    if (service !== 'all' && entry.service !== service) return false
    if (level !== 'all' && (entry.severity === null || severityRank[entry.severity] < levelFilterRank[level]))
      return false
    if (!needle) return true
    return searchText(entry).includes(needle)
  })
}

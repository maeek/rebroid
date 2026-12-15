import { parseLogRecord, type LogSeverity } from '@/shared/ui/logs/structured-log-line'
import type {
  ServiceLogComponent,
  ServiceLogEntry,
  ServiceLogs,
  ServiceLogSource
} from '@/shared/contracts/service-logs'
import type { AdjustableLogService, LogLevel } from '@rebroid/core/logging/log-level'

export type LogService = AdjustableLogService | 'edge' | 'ocr-sidecar' | 'firewall-agent' | 'egress-adapter'

/** How an administrator changes a service's level, if at all. */
type LogLevelControl =
  /** `info` and `debug` say what each adds, from what the service writes at that level. */
  | { kind: 'runtime'; info: string; debug: string }
  /** Read from REBROID_LOG_LEVEL when the container starts. */
  | { kind: 'startup' }
  /** The service writes one fixed set of levels. */
  | { kind: 'fixed' }

export type LogServiceInfo = {
  service: LogService
  label: string
  role: string
  /** The container whose Docker log holds its lines. */
  component: ServiceLogComponent
  control: LogLevelControl
}

/** Every Rebroid service that writes diagnostic logs: those that change at runtime first. */
export const logServices: readonly LogServiceInfo[] = [
  {
    service: 'orchestrator',
    label: 'Orchestrator',
    role: 'Devices, workflows and Docker',
    component: 'rebroid',
    control: {
      kind: 'runtime',
      info: 'start-up, device, gateway and cleanup events',
      debug: 'every API request and background retries'
    }
  },
  {
    service: 'web',
    label: 'Web console',
    role: 'Pages and sign-in',
    component: 'rebroid',
    control: { kind: 'runtime', info: 'first sign-in setup', debug: 'settings sync retries' }
  },
  {
    service: 'display-sidecar',
    label: 'Display',
    role: 'Device screen streaming',
    component: 'display-sidecar',
    control: {
      kind: 'runtime',
      info: 'start-up and device checks',
      debug: "every API request and each stream's connection steps"
    }
  },
  {
    service: 'external-adb',
    label: 'External devices',
    role: 'ADB broker for phones and VMs',
    component: 'external-adb',
    control: { kind: 'runtime', info: 'start-up', debug: 'every API request and device verification steps' }
  },
  {
    service: 'edge',
    label: 'HTTPS entry point',
    role: 'nginx; requests only at Debug',
    component: 'rebroid',
    control: { kind: 'startup' }
  },
  {
    service: 'ocr-sidecar',
    label: 'OCR',
    role: 'Screen text for workflows',
    component: 'ocr-sidecar',
    control: { kind: 'startup' }
  },
  {
    service: 'firewall-agent',
    label: 'Firewall agent',
    role: 'Per-device outbound rules',
    component: 'firewall-agent',
    control: { kind: 'fixed' }
  },
  {
    service: 'egress-adapter',
    label: 'Egress adapters',
    role: 'VPN gateway routing',
    component: 'egress-adapter',
    control: { kind: 'fixed' }
  }
]

export const logServiceInfo = (service: LogService) => logServices.find(info => info.service === service)

export const logLevelOptions = [
  { value: 'error', label: 'Errors' },
  { value: 'warn', label: 'Warnings' },
  { value: 'info', label: 'Info' },
  { value: 'debug', label: 'Debug' }
] as const satisfies readonly { value: LogLevel; label: string }[]

/** What a service writes at a level: each level adds to the one before it. */
export const logLevelSummary = (control: Extract<LogLevelControl, { kind: 'runtime' }>, level: LogLevel) => {
  if (level === 'error') return 'Failures only.'
  if (level === 'warn') return 'Failures and problems it recovered from.'
  if (level === 'info') return `Warnings, plus ${control.info}.`
  return `Info, plus ${control.debug}.`
}

export const logLevelLabel = (level: LogLevel) => logLevelOptions.find(option => option.value === level)?.label ?? level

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
}

/** The entries newest first, each read as a structured record where it is one. */
export const toLogEntryViews = (logs: ServiceLogs): LogEntryView[] => {
  const sources = new Map(logs.sources.map(source => [source.containerId, source]))
  const seen = new Map<string, number>()
  const views = logs.entries.map(entry => {
    const source = sources.get(entry.containerId)
    const record = parseLogRecord(entry.text)
    const base = `${entry.containerId}|${entry.timestamp ?? ''}|${entry.text.length}`
    const occurrence = seen.get(base) ?? 0
    seen.set(base, occurrence + 1)
    return {
      id: `${base}|${occurrence}`,
      source,
      service: source ? serviceFor(source.component, record?.service) : null,
      severity: record?.severity ?? null,
      time: record?.time ?? entry.timestamp,
      message: record ? record.message : entry.text,
      fields: record?.fields ?? {},
      stream: entry.stream,
      structured: Boolean(record),
      raw: entry.text
    } satisfies LogEntryView
  })
  return views.reverse()
}

export type LogLevelFilter = 'all' | 'info' | 'warn' | 'error'

const severityRank: Record<LogSeverity, number> = { trace: 0, debug: 1, info: 2, warn: 3, error: 4, fatal: 5 }

const levelFilterRank: Record<Exclude<LogLevelFilter, 'all'>, number> = { info: 2, warn: 3, error: 4 }

export const logLevelFilterOptions = [
  { value: 'all', label: 'All levels' },
  { value: 'info', label: 'Info and above' },
  { value: 'warn', label: 'Warnings and errors' },
  { value: 'error', label: 'Errors only' }
] as const satisfies readonly { value: LogLevelFilter; label: string }[]

export type LogEntryFilters = { service: LogService | 'all'; level: LogLevelFilter; search: string }

export const filterLogEntries = (entries: readonly LogEntryView[], { service, level, search }: LogEntryFilters) => {
  const needle = search.trim().toLocaleLowerCase()
  return entries.filter(entry => {
    if (service !== 'all' && entry.service !== service) return false
    if (level !== 'all' && (entry.severity === null || severityRank[entry.severity] < levelFilterRank[level]))
      return false
    if (!needle) return true
    return (
      entry.raw.toLocaleLowerCase().includes(needle) ||
      Boolean(entry.source?.containerName.toLocaleLowerCase().includes(needle))
    )
  })
}

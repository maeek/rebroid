import { sourceLocale, type Locale } from '@/i18n/locales'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

/** `step` is startup work; `wait` is time spent before the viewer was opened, which is not startup work. */
type StartupPhaseKind = 'step' | 'wait'
/** `id` names the phase; the viewer translates it as `viewer.diagnostics.startup.phases.<id>`. */
export type StartupPhase = { id: string; start: number; end: number; kind: StartupPhaseKind }

export type StartupTimings = {
  phases: StartupPhase[]
  readyAt: number | null
  firstFrameAt: number | null
}

type ViewerDurations = { requestToConnectMs: number; connectToFrameMs: number }

export const startupRuntimeKey = (app?: AppDefinition) =>
  app?.containerId
    ? `${app.id}:${app.containerId}:${app.provisioningStartedAt?.getTime() ?? app.lastStartedAt?.getTime() ?? 0}`
    : null

const eventLabels: Record<string, string> = {
  'Lifecycle stage: container_creating': 'Container creation started',
  'Container created': 'Container created',
  'Container created for start': 'Container created',
  'Lifecycle stage: container_starting': 'Container start requested',
  'Container start requested': 'Container started',
  'Android boot completed': 'Android ready',
  'Android network attachment completed': 'Display network attached',
  'Prepared Android remote access': 'ADB ready',
  'Lifecycle stage: ready': 'App ready'
}

/** The payload field holding how long the work that ended at a milestone took, measured by the orchestrator. */
const durationFields: Record<string, string> = {
  'Display network attached': 'networkAttachmentMs',
  'ADB ready': 'elapsedMs'
}

type Observation = { at: number; durationMs?: number }

const readDuration = (details: Record<string, unknown>, field: string | undefined) => {
  if (!field) return undefined
  const value = details[field]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

const readObservations = (app: AppDefinition, output: string | undefined, attemptStart: number) => {
  const observations = new Map<string, Observation>()
  for (const line of (output ?? '').split('\n')) {
    const timestampEnd = line.indexOf(' ')
    const at = Date.parse(line.slice(0, timestampEnd))
    if (!Number.isFinite(at) || at < attemptStart) continue
    const payloadAt = line.indexOf(' {', timestampEnd)
    const message = line.slice(timestampEnd + 1, payloadAt < 0 ? undefined : payloadAt)
    const label = Object.hasOwn(eventLabels, message) ? eventLabels[message] : undefined
    if (!label || observations.has(label)) continue
    try {
      const context: unknown = payloadAt < 0 ? {} : JSON.parse(line.slice(payloadAt + 1))
      if (!context || typeof context !== 'object' || Array.isArray(context)) continue
      const details = context as Record<string, unknown>
      if (typeof details.containerId === 'string' && details.containerId !== app.containerId) continue
      if (message === 'Android network attachment completed' && details.outcome !== 'connected') continue
      observations.set(label, { at, durationMs: readDuration(details, durationFields[label]) })
    } catch {
      // A truncated or malformed log line cannot establish a milestone.
    }
  }
  return observations
}

/**
 * Turns milestones into phases with real start and end times. Boot and the display network attachment run in
 * parallel after the container starts; ADB setup waits for both. Phases whose start is not logged begin where the
 * work that precedes them ended.
 */
const derivePhases = (
  observations: Map<string, Observation>,
  frameAt: number | null,
  viewer: ViewerDurations | undefined
): StartupPhase[] => {
  const at = (label: string) => observations.get(label)?.at
  const phases: StartupPhase[] = []
  const add = (id: string, start: number | undefined, end: number | undefined, kind: StartupPhaseKind = 'step') => {
    if (start === undefined || end === undefined || end < start) return
    phases.push({ id, start, end, kind })
  }
  const notBefore = (value: number, floor: number | undefined) => (floor === undefined ? value : Math.max(value, floor))
  const started = at('Container started')
  add('create', at('Container creation started'), at('Container created'))
  add('start', at('Container start requested') ?? at('Container created'), started)
  const booted = at('Android ready')
  add('boot', started, booted)
  const network = observations.get('Display network attached')
  if (network) {
    const measured = network.durationMs === undefined ? undefined : network.at - network.durationMs
    add('network', notBefore(measured ?? started ?? network.at, started), network.at)
  }
  const adb = observations.get('ADB ready')
  if (adb) {
    // ADB setup starts once both parallel branches settle, so its measured start never precedes them.
    const prerequisites = [booted, network?.at].filter(value => value !== undefined)
    const after = prerequisites.length > 0 ? Math.max(...prerequisites) : undefined
    const measured = adb.durationMs === undefined ? undefined : adb.at - adb.durationMs
    add('adb', measured === undefined ? after : notBefore(measured, after), adb.at)
  }
  const ready = at('App ready')
  const workEnd = phases.length > 0 ? Math.max(...phases.map(phase => phase.end)) : undefined
  if (ready !== undefined && workEnd !== undefined && ready > workEnd) add('finish', workEnd, ready)
  if (frameAt === null) return phases
  const startupEnd = ready ?? workEnd
  if (!viewer) {
    // Without the viewer's own timings the wait before opening the viewer cannot be separated out.
    add('first-frame', startupEnd ?? frameAt, frameAt, 'wait')
    return phases
  }
  const connectAt = frameAt - viewer.connectToFrameMs
  const requestAt = connectAt - viewer.requestToConnectMs
  if (startupEnd !== undefined && requestAt > startupEnd) add('viewer-wait', startupEnd, requestAt, 'wait')
  add('viewer-session', requestAt, connectAt)
  add('viewer-stream', connectAt, frameAt)
  return phases
}

export const readStartupTimings = (
  app: AppDefinition,
  output: string | undefined,
  firstFrameAt?: number,
  viewer?: ViewerDurations
): StartupTimings => {
  const attemptStart = app.provisioningStartedAt?.getTime() ?? app.lastStartedAt?.getTime()
  const observations =
    attemptStart !== undefined && Number.isFinite(attemptStart)
      ? readObservations(app, output, attemptStart)
      : new Map<string, Observation>()
  const frameAt =
    firstFrameAt !== undefined &&
    Number.isFinite(new Date(firstFrameAt).getTime()) &&
    attemptStart !== undefined &&
    firstFrameAt >= attemptStart
      ? firstFrameAt
      : null
  const phases = observations.size > 0 ? derivePhases(observations, frameAt, viewer) : []
  return {
    phases,
    readyAt: observations.get('App ready')?.at ?? null,
    firstFrameAt: frameAt
  }
}

const tenthsFormats = new Map<Locale, Intl.NumberFormat>()

/** Seconds with one decimal in the reader's notation: "23.0" in English, "23,0" in Polish. */
const formatTenths = (seconds: number, locale: Locale) => {
  let format = tenthsFormats.get(locale)
  if (!format) {
    format = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false })
    tenthsFormats.set(locale, format)
  }
  // Round the way `toFixed` does, then let the locale write the decimal mark.
  return format.format(Number(seconds.toFixed(1)))
}

/** An elapsed startup time such as "23.0 s" or "1 min 4.2 s". A negative span has no value and reads as "—". */
export const startupElapsed = (milliseconds: number, locale: Locale = sourceLocale) => {
  if (milliseconds < 0) return '—'
  if (milliseconds < 60_000) return `${formatTenths(milliseconds / 1000, locale)} s`
  return `${Math.floor(milliseconds / 60_000)} min ${formatTenths((milliseconds % 60_000) / 1000, locale)} s`
}

const shareFormats = new Map<Locale, Intl.NumberFormat>()

/** A phase's share of startup as a whole percent; a share under one percent reads as "<1%". */
export const formatStartupShare = (share: number, locale: Locale = sourceLocale) => {
  let format = shareFormats.get(locale)
  if (!format) {
    format = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 })
    shareFormats.set(locale, format)
  }
  return share < 0.01 ? `<${format.format(0.01)}` : format.format(Math.round(share * 100) / 100)
}

/** An axis tick: tenths under a second, whole seconds under a minute, then minutes and seconds. */
export const formatStartupTick = (milliseconds: number, locale: Locale = sourceLocale) => {
  if (milliseconds < 1_000) return `${formatTenths(milliseconds / 1000, locale)} s`
  if (milliseconds < 60_000) return `${Math.round(milliseconds / 1000)} s`
  const seconds = Math.round((milliseconds % 60_000) / 1000)
  return seconds === 0 ? `${Math.floor(milliseconds / 60_000)} min` : `${Math.floor(milliseconds / 60_000)}:${seconds}`
}

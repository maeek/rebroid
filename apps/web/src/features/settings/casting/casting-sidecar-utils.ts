import type { AndroidApplication } from '@/shared/contracts/application'
import type { DisplaySidecarSession } from '@/shared/contracts/diagnostics'

export const castingErrorMessage = (error: unknown, fallback: string) =>
  (error instanceof Error ? error.message : fallback).replace(/display sidecar/gi, 'casting sidecar')

/** A raw health detail as display text; `null`, `true` and `false` use the given words. */
export const formatHealthDetail = (value: unknown, words: { none: string; yes: string; no: string }) => {
  if (value === null) return words.none
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? words.yes : words.no
  if (typeof value === 'number') return String(value)
  return undefined
}

export const activeStatuses = new Set(['created', 'active'])

/** Health details shown for the display service, in display order. */
export const castingDetailKeys = [
  'autoStart',
  'containerId',
  'containerName',
  'error',
  'exitCode',
  'finishedAt',
  'image',
  'port',
  'publishedHostPort',
  'containerStatus',
  'oomKilled',
  'startedAt',
  'restartCount'
] as const

export type CastingDetailKey = (typeof castingDetailKeys)[number]

export type CastingApplication = Pick<AndroidApplication, 'id' | 'name' | 'ownerUserId'>

export const sessionOwnerId = (session: DisplaySidecarSession, app?: CastingApplication) =>
  session.ownerUserId ?? app?.ownerUserId

export const sessionSearchText = (session: DisplaySidecarSession, app?: CastingApplication) =>
  [session.id, session.applicationId, session.deviceName ?? app?.name, sessionOwnerId(session, app), session.status]
    .filter(Boolean)
    .join(' ')

export const filterSessions = (
  sessions: DisplaySidecarSession[],
  appsById: ReadonlyMap<string, CastingApplication>,
  { search, status, applicationId, ownerId }: { search: string; status: string; applicationId: string; ownerId: string }
) => {
  const query = search.trim().toLowerCase()
  return sessions.filter(session => {
    if (status !== 'all' && session.status !== status) return false
    if (applicationId !== 'all' && session.applicationId !== applicationId) return false
    const app = session.applicationId ? appsById.get(session.applicationId) : undefined
    const owner = sessionOwnerId(session, app)
    if (ownerId !== 'all' && owner !== ownerId) return false
    if (!query) return true
    return sessionSearchText(session, app).toLowerCase().includes(query)
  })
}

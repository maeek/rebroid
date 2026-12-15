import type { AndroidApplication } from '@/shared/contracts/application'
import type { DisplaySidecarSession } from '@/shared/contracts/diagnostics'
import type { SortingState } from '@tanstack/react-table'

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

export const sortSessions = (sessions: DisplaySidecarSession[], sorting: SortingState) => {
  const activeSorting = sorting.length > 0 ? sorting : [{ id: 'lastActivityAt', desc: true }]
  return [...sessions].sort((left, right) => {
    for (const item of activeSorting) {
      const multiplier = item.desc ? -1 : 1
      let result = 0
      if (item.id === 'application') result = (left.applicationId ?? '').localeCompare(right.applicationId ?? '')
      else if (item.id === 'id') result = left.id.localeCompare(right.id)
      else if (item.id === 'status') result = left.status.localeCompare(right.status)
      else if (item.id === 'lastActivityAt') {
        result = new Date(left.lastActivityAt).getTime() - new Date(right.lastActivityAt).getTime()
      } else if (item.id === 'expiresAt') {
        result = new Date(left.expiresAt).getTime() - new Date(right.expiresAt).getTime()
      }
      if (result !== 0) return result * multiplier
    }
    return left.id.localeCompare(right.id)
  })
}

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

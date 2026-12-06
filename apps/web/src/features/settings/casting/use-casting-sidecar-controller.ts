'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from '@/hooks/use-toast'
import {
  getDisplaySidecarHealthAction,
  listDisplaySidecarSessionsAction,
  repairDisplaySidecarAction,
  releaseDisplaySidecarSessionAction
} from '@/server/orchestrator/diagnostics/actions'
import { successfulBulkIds, summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import { retainVisibleSelectedIds } from '@/shared/model/visible-selection'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import {
  activeStatuses,
  castingErrorMessage,
  filterSessions,
  sessionSearchText,
  sortSessions
} from './casting-sidecar-utils'
import type { CastingApplication } from './casting-sidecar-utils'
import type { DisplaySidecarSession, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { SortingState } from '@tanstack/react-table'

export const useCastingSidecarController = ({
  initialHealth,
  initialSessions,
  provider = 'managed',
  readHealth = getDisplaySidecarHealthAction,
  applications,
  refreshKey,
  onRefreshComplete
}: {
  initialHealth: ServiceHealth
  initialSessions: DisplaySidecarSession[] | null
  provider?: 'managed' | 'external'
  readHealth?: () => Promise<ServiceHealth>
  applications: CastingApplication[]
  refreshKey: number
  onRefreshComplete?: (succeeded: boolean) => void
}) => {
  const [health, setHealth] = useState(initialHealth)
  const lastRefreshKey = useRef(0)
  const [sessions, setSessions] = useState(initialSessions ?? [])
  const [sessionsKnown, setSessionsKnown] = useState(initialSessions !== null)
  const [busy, setBusy] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [submittedSearch, setSubmittedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [applicationFilter, setApplicationFilter] = useState('all')
  const [ownerFilter, setOwnerFilter] = useState('all')
  const [sorting, setSorting] = useState<SortingState>([{ id: 'lastActivityAt', desc: true }])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [pendingEndSessions, setPendingEndSessions] = useState<DisplaySidecarSession[]>([])
  const appsById = useMemo(() => new Map(applications.map(app => [app.id, app])), [applications])
  const candidates = useMemo(
    () =>
      filterSessions(sessions, appsById, {
        search: '',
        status: statusFilter,
        applicationId: applicationFilter,
        ownerId: ownerFilter
      }),
    [applicationFilter, appsById, ownerFilter, sessions, statusFilter]
  )
  const {
    rows: filteredSessions,
    searchItems,
    focusRow
  } = useLocalGridSearch(
    candidates,
    submittedSearch,
    session => {
      const app = session.applicationId ? appsById.get(session.applicationId) : undefined
      return {
        key: session.id,
        title: session.deviceName ?? app?.name ?? session.id,
        detail: session.status + ' · ' + session.id,
        keywords: sessionSearchText(session, app)
      }
    },
    () => {
      setSearch('')
      setSubmittedSearch('')
    }
  )
  const sortedSessions = useMemo(() => sortSessions(filteredSessions, sorting), [filteredSessions, sorting])
  const selectedSessions = sortedSessions.filter(session => selectedIds.has(session.id))

  useEffect(() => {
    setSelectedIds(current => retainVisibleSelectedIds(sortedSessions, current))
  }, [sortedSessions])

  const updateDisplayState = useCallback(
    async (nextHealth: ServiceHealth) => {
      setHealth(nextHealth)
      setSessionsKnown(false)
      if (nextHealth.ok || provider === 'external') {
        setSessions(
          await (provider === 'external'
            ? listDisplaySidecarSessionsAction(provider)
            : listDisplaySidecarSessionsAction())
        )
        setSessionsKnown(true)
      }
    },
    [provider]
  )

  const refresh = useCallback(async () => {
    setBusy('refresh')
    setSessionsKnown(false)
    let succeeded = false
    try {
      await updateDisplayState(await readHealth())
      succeeded = true
    } catch (error) {
      toast({
        title: 'Could not load casting sessions',
        description: castingErrorMessage(error),
        variant: 'danger'
      })
    } finally {
      setBusy(null)
      onRefreshComplete?.(succeeded)
    }
  }, [onRefreshComplete, readHealth, updateDisplayState])

  useEffect(() => {
    if (refreshKey > 0 && refreshKey !== lastRefreshKey.current) {
      lastRefreshKey.current = refreshKey
      void refresh()
    }
  }, [refresh, refreshKey])

  const restartSidecar = async () => {
    setBusy('restart')
    setSessionsKnown(false)
    try {
      const result = await repairDisplaySidecarAction().catch(() => null)
      if (!result || (!result.ok && result.error.code === 'upstream_unavailable')) {
        toast({
          title: 'Display service recovery unconfirmed',
          description: `Recovery may still be in progress. Check the display service status before retrying.${
            result ? ` Request ID ${result.requestId}.` : ''
          }`,
          variant: 'warning'
        })
        const currentHealth = await getDisplaySidecarHealthAction().catch(() => null)
        if (currentHealth) await updateDisplayState(currentHealth)
        return
      }
      if (!result.ok) {
        toast({
          title: 'Could not recover the display service',
          description: `${result.error.message} Request ID ${result.requestId}.`,
          variant: 'danger'
        })
        return
      }
      if (result.data.ok) {
        toast({ title: 'Display service is ready', variant: 'success' })
      } else {
        toast({
          title: 'Display service is still unavailable',
          description: result.data.message,
          variant: 'warning'
        })
      }
      await updateDisplayState(result.data)
    } catch (error) {
      toast({ title: 'Could not load casting sessions', description: castingErrorMessage(error), variant: 'danger' })
    } finally {
      setBusy(null)
    }
  }

  const endSessions = async () => {
    const targets = pendingEndSessions.filter(session => health.ok || session.provider === 'external')
    if (targets.length === 0) return
    setBusy(targets.length === 1 ? targets[0].id : 'bulk')
    try {
      const results = await Promise.allSettled(
        targets.map(async session => {
          if (!activeStatuses.has(session.status)) return session
          if (session.provider !== 'external') return releaseDisplaySidecarSessionAction(session.id)
          const released = await releaseDisplaySidecarSessionAction(session.id, true)
          return { ...session, status: released.status, lastActivityAt: released.lastActivityAt }
        })
      )
      const endedById = new Map(
        results.flatMap(result => (result.status === 'fulfilled' ? [[result.value.id, result.value] as const] : []))
      )
      const endedIds = successfulBulkIds(targets, results)
      setSessions(current => current.map(session => endedById.get(session.id) ?? session))
      setSelectedIds(current => new Set([...current].filter(id => !endedIds.has(id))))
      if (targets.length > 1 || endedIds.size) setPendingEndSessions([])
      const feedback = summarizeBulkResults(
        results,
        targets.length === 1 ? 'Display session ended' : 'Selected display sessions ended',
        targets.length === 1 ? 'Could not end display session' : 'Could not end all display sessions'
      )
      toast({ variant: 'success', ...feedback })
    } finally {
      setBusy(null)
    }
  }

  return {
    health,
    busy,
    restartSidecar,
    sessions,
    sessionsKnown,
    activeManagedSessions:
      health.ok && sessionsKnown
        ? sessions.filter(session => session.provider !== 'external' && activeStatuses.has(session.status)).length
        : null,
    search,
    setSearch,
    submittedSearch,
    setSubmittedSearch,
    statusFilter,
    setStatusFilter,
    applicationFilter,
    setApplicationFilter,
    ownerFilter,
    setOwnerFilter,
    sorting,
    setSorting,
    selectedIds,
    setSelectedIds,
    pendingEndSessions,
    setPendingEndSessions,
    appsById,
    selectedSessions,
    sortedSessions,
    searchItems,
    focusRow,
    endSessions
  }
}

export type CastingSidecarController = ReturnType<typeof useCastingSidecarController>

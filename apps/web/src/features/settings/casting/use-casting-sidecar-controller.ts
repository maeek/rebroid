'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  getDisplaySidecarHealthAction,
  listDisplaySidecarSessionsAction,
  repairDisplaySidecarAction,
  releaseDisplaySidecarSessionsAction
} from '@/server/orchestrator/diagnostics/actions'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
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
  const t = useTranslations('settingsCasting.controller')
  const tStatus = useTranslations('settingsCasting.sessions')
  const failureText = useFailureText()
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
        detail: tStatus('statusValue', { status: session.status }) + ' · ' + session.id,
        keywords: sessionSearchText(session, app)
      }
    },
    () => {
      setSearch('')
      setSubmittedSearch('')
    }
  )
  const sortedSessions = useMemo(() => sortSessions(filteredSessions, sorting), [filteredSessions, sorting])
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(sortedSessions)
  const selectedSessions = sortedSessions.filter(session => selectedIds.has(session.id))

  const listSessions = useCallback(
    () => (provider === 'external' ? listDisplaySidecarSessionsAction(provider) : listDisplaySidecarSessionsAction()),
    [provider]
  )

  const updateDisplayState = useCallback(
    async (nextHealth: ServiceHealth) => {
      setHealth(nextHealth)
      setSessionsKnown(false)
      if (nextHealth.ok || provider === 'external') {
        setSessions(await listSessions())
        setSessionsKnown(true)
      }
    },
    [listSessions, provider]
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
        title: t('loadFailed'),
        description: castingErrorMessage(error, t('unknownError')),
        variant: 'danger'
      })
    } finally {
      setBusy(null)
      onRefreshComplete?.(succeeded)
    }
  }, [onRefreshComplete, readHealth, t, updateDisplayState])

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
          title: t('recoveryUnconfirmed'),
          description: result
            ? t('recoveryUnconfirmedReference', { requestId: result.requestId })
            : t('recoveryUnconfirmedDescription'),
          variant: 'warning'
        })
        const currentHealth = await getDisplaySidecarHealthAction().catch(() => null)
        if (currentHealth) await updateDisplayState(currentHealth)
        return
      }
      if (!result.ok) {
        toast({
          title: t('recoverFailed'),
          description: t('recoverFailedDescription', { message: result.error.message, requestId: result.requestId }),
          variant: 'danger'
        })
        return
      }
      if (result.data.ok) {
        toast({ title: t('ready'), variant: 'success' })
      } else {
        toast({
          title: t('stillUnavailable'),
          description: result.data.message,
          variant: 'warning'
        })
      }
      await updateDisplayState(result.data)
    } catch (error) {
      toast({
        title: t('loadFailed'),
        description: castingErrorMessage(error, t('unknownError')),
        variant: 'danger'
      })
    } finally {
      setBusy(null)
    }
  }

  const endSessions = async () => {
    const targets = pendingEndSessions.filter(session => health.ok || session.provider === 'external')
    if (targets.length === 0) return
    setBusy(targets.length === 1 ? targets[0].id : 'bulk')
    try {
      const active = targets.filter(session => activeStatuses.has(session.status))
      const { values, succeededIds } = await runBulkAction(
        failureText,
        active,
        items =>
          releaseDisplaySidecarSessionsAction(
            items.map(session => ({ id: session.id, external: session.provider === 'external' }))
          ),
        {
          successTitle: targets.length === 1 ? t('endedOne') : t('endedMany'),
          failureTitle: targets.length === 1 ? t('endFailedOne') : t('endFailedMany')
        }
      )
      setSessions(current =>
        current.map(session => {
          const released = values.get(session.id)
          if (!released || session.provider !== 'external') return released ?? session
          return { ...session, status: released.status, lastActivityAt: released.lastActivityAt }
        })
      )
      const failedIds = new Set(active.filter(session => !succeededIds.has(session.id)).map(session => session.id))
      deselect(new Set(targets.filter(session => !failedIds.has(session.id)).map(session => session.id)))
      if (targets.length > 1 || !failedIds.size) setPendingEndSessions([])
      if (failedIds.size) {
        // A failed request may have ended sessions without saying so.
        const listed = await listSessions().catch(() => null)
        if (listed) setSessions(listed)
      }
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

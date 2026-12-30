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
import { useAddressFilters } from '@/shared/ui/data-grid/use-address-filters'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { activeStatuses, castingErrorMessage, filterSessions, sessionSearchText } from './casting-sidecar-utils'
import type { CastingApplication } from './casting-sidecar-utils'
import type { DisplaySidecarSession, ServiceHealth } from '@/shared/contracts/diagnostics'

const filterChoices = { status: null, device: null, owner: null }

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
  /** Undefined while they are being read, and null when they could not be read. */
  initialSessions?: DisplaySidecarSession[] | null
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
  const [sessionsKnown, setSessionsKnown] = useState(Boolean(initialSessions))
  const [sessionsLoading, setSessionsLoading] = useState(initialSessions === undefined)
  if (sessionsLoading && initialSessions !== undefined) {
    setSessionsLoading(false)
    setSessions(initialSessions ?? [])
    setSessionsKnown(initialSessions !== null)
  }
  const [busy, setBusy] = useState<string | null>(null)
  // The page of external devices lists them below another list, so its address does not name their filters.
  const inAddress = { local: provider === 'external' }
  const { filters, setFilters, resetFilters } = useAddressFilters(filterChoices, inAddress)
  const [pendingEndSessions, setPendingEndSessions] = useState<DisplaySidecarSession[]>([])
  const appsById = useMemo(() => new Map(applications.map(app => [app.id, app])), [applications])
  const candidates = useMemo(
    () =>
      filterSessions(sessions, appsById, {
        search: '',
        status: filters.status,
        applicationId: filters.device,
        ownerId: filters.owner
      }),
    [appsById, filters, sessions]
  )
  const {
    rows: visibleSessions,
    focusRow,
    search
  } = useAddressGridSearch(
    candidates,
    session => {
      const app = session.applicationId ? appsById.get(session.applicationId) : undefined
      return {
        key: session.id,
        title: session.deviceName ?? app?.name ?? session.id,
        detail: tStatus('statusValue', { status: session.status }) + ' · ' + session.id,
        keywords: sessionSearchText(session, app)
      }
    },
    inAddress
  )
  const { selectedIds, selected: selectedSessions, setSelectedIds, deselect } = useRowSelection(visibleSessions)

  const listSessions = useCallback(
    () => (provider === 'external' ? listDisplaySidecarSessionsAction(provider) : listDisplaySidecarSessionsAction()),
    [provider]
  )

  const updateDisplayState = useCallback(
    async (nextHealth: ServiceHealth) => {
      setHealth(nextHealth)
      setSessionsKnown(false)
      // What is read here is newer than what the page still waits for.
      setSessionsLoading(false)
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
    sessionsLoading,
    activeManagedSessions:
      health.ok && sessionsKnown
        ? sessions.filter(session => session.provider !== 'external' && activeStatuses.has(session.status)).length
        : null,
    search,
    filters,
    setFilters,
    resetFilters,
    selectedIds,
    setSelectedIds,
    pendingEndSessions,
    setPendingEndSessions,
    appsById,
    selectedSessions,
    visibleSessions,
    focusRow,
    endSessions
  }
}

export type CastingSidecarController = ReturnType<typeof useCastingSidecarController>

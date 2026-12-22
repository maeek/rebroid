'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useValueChange } from '@/hooks/use-value-change'
import { isActiveRunStatus, runStatusFromEvent } from '@/shared/model/automation-run-status'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { useRunEventSubscription } from '@/shared/model/live/use-run-event-subscription'
import type { AutomationRun, AutomationRunEvent, AutomationRunStatus } from '@/shared/contracts/automation'

type StreamErrorKey = 'reconnecting' | 'unavailable' | 'loadFailed'

export const useAutomationRunEvents = (run: Pick<AutomationRun, 'id' | 'status'>, enabled = true) => {
  const { id: runId, status: serverStatus } = run
  const [events, setEvents] = useState<AutomationRunEvent[]>([])
  const [state, setState] = useState({ runId, status: serverStatus })
  const t = useTranslations('sharedUi.runEvents.stream')
  // Message keys, translated on return so a language change also updates a shown error.
  const [streamError, setStreamError] = useState<StreamErrorKey | null>(null)
  const live = useStreamLive()
  const [upToDate, setUpToDate] = useState(false)
  const [hasLoadedEvents, setHasLoadedEvents] = useState(false)
  const statusRef = useRef(serverStatus)
  const cursor = useRef(0)
  const sameRun = state.runId === runId
  const status = sameRun && isActiveRunStatus(serverStatus) ? state.status : serverStatus
  const getServerStatus = useEffectEvent(() => serverStatus)

  useValueChange([runId], () => {
    setState({ runId, status: serverStatus })
    setEvents([])
    setHasLoadedEvents(false)
    setStreamError(null)
  })
  useValueChange([runId, enabled], () => setUpToDate(false))
  useValueChange([live], () => {
    // The next read, a few seconds later, clears it.
    if (!live && enabled && upToDate && isActiveRunStatus(status)) setStreamError('reconnecting')
  })

  useEffect(() => {
    cursor.current = 0
    statusRef.current = getServerStatus()
  }, [runId])

  useEffect(() => {
    if (serverStatus === 'queued' || !isActiveRunStatus(statusRef.current)) return
    statusRef.current = serverStatus
    setState({ runId, status: serverStatus })
  }, [runId, serverStatus])

  const applyEventStatus = (next: AutomationRunStatus) => {
    if (next === 'queued' || next === statusRef.current || !isActiveRunStatus(statusRef.current)) return
    statusRef.current = next
    setState({ runId, status: next })
  }

  useRunEventSubscription(enabled ? runId : undefined, () => ({
    after: cursor.current,
    isLive: () => isActiveRunStatus(statusRef.current),
    onEvents: nextEvents => {
      cursor.current = nextEvents[nextEvents.length - 1].sequence
      setEvents(current => current.concat(nextEvents))
      for (const event of nextEvents) {
        const next = runStatusFromEvent(event)
        if (next) applyEventStatus(next)
      }
    },
    onReady: () => {
      setStreamError(null)
      setHasLoadedEvents(true)
      setUpToDate(true)
    },
    onError: () => {
      setUpToDate(false)
      setStreamError(isActiveRunStatus(statusRef.current) ? 'unavailable' : 'loadFailed')
    }
  }))

  return {
    status,
    events: sameRun ? events : [],
    streamError: sameRun && streamError ? t(streamError) : null,
    hasLoadedEvents: sameRun && hasLoadedEvents,
    /** Whether the run's events arrive as they happen. While they don't, the page also has to ask for the run. */
    connected: sameRun && isActiveRunStatus(status) && live && upToDate
  }
}

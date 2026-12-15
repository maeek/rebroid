'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useValueChange } from '@/hooks/use-value-change'
import { isActiveRunStatus, runStatusFromEvent } from '@/shared/model/automation-run-status'
import { subscribeToRunEvents } from '@/shared/model/run-event-delivery'
import type { AutomationRun, AutomationRunEvent, AutomationRunStatus } from '@/shared/contracts/automation'

type StreamErrorKey = 'reconnecting' | 'invalidEvent' | 'unavailable' | 'loadFailed'

export const useAutomationRunEvents = (run: Pick<AutomationRun, 'id' | 'status'>, enabled = true) => {
  const { id: runId, status: serverStatus } = run
  const [events, setEvents] = useState<AutomationRunEvent[]>([])
  const [state, setState] = useState({ runId, status: serverStatus })
  const t = useTranslations('sharedUi.runEvents.stream')
  // Message keys, translated on return so a language change also updates a shown error.
  const [streamError, setStreamError] = useState<StreamErrorKey | null>(null)
  const [connected, setConnected] = useState(false)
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

  useEffect(() => {
    cursor.current = 0
    statusRef.current = getServerStatus()
  }, [runId])

  useEffect(() => {
    if (serverStatus === 'queued' || !isActiveRunStatus(statusRef.current)) return
    statusRef.current = serverStatus
    setState({ runId, status: serverStatus })
  }, [runId, serverStatus])

  const applyEventStatus = useEffectEvent((next: AutomationRunStatus) => {
    if (next === 'queued' || next === statusRef.current || !isActiveRunStatus(statusRef.current)) return
    statusRef.current = next
    setState({ runId, status: next })
  })

  useEffect(() => {
    // Each subscription starts disconnected until the event stream reports ready.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConnected(false)
    if (!enabled) return
    return subscribeToRunEvents({
      runId,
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
      },
      onConnected: () => setConnected(true),
      onDisconnect: () => {
        setConnected(false)
        setStreamError('reconnecting')
      },
      onError: reason => {
        setConnected(false)
        if (reason === 'invalid-event') setStreamError('invalidEvent')
        else setStreamError(isActiveRunStatus(statusRef.current) ? 'unavailable' : 'loadFailed')
      }
    })
  }, [enabled, runId])

  return {
    status,
    events: sameRun ? events : [],
    streamError: sameRun && streamError ? t(streamError) : null,
    hasLoadedEvents: sameRun && hasLoadedEvents,
    connected: sameRun && isActiveRunStatus(status) && connected
  }
}

'use client'

import { createContext, useContext, useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { QueryObserver, useQueryClient } from '@tanstack/react-query'
import { sendBff } from '@/lib/http/bff'
import { virtualMachineListQueryKey } from '../virtual-machines/query-keys'
import {
  applyEventToConsoles,
  applyEventToMachines,
  consoleAutomationQueryKey,
  type ConsoleAutomationStates
} from '../virtual-machines/virtual-machine-cache'
import { startLiveEventStream } from './live-event-stream'
import type { LiveEvent, LiveEventStream } from '@/shared/contracts/live-events'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'

/** Short enough that a renewal without an answer is tried again before the stream's token runs out. */
const mintTimeoutMs = 7_000

const mintLiveEventStream = (signal: AbortSignal) =>
  sendBff<LiveEventStream>('/api/bff/events', {}, 'POST', AbortSignal.any([signal, AbortSignal.timeout(mintTimeoutMs)]))

/** What the stream's events patch. A snapshot fills these once per connection, so nothing else would restore them. */
const patchedQueryKeys = [virtualMachineListQueryKey, consoleAutomationQueryKey]

const LiveContext = createContext(false)

/**
 * The tab's one live stream. Mounted once, around the whole console, it keeps the machine list, host read states and
 * console automation states current whatever page is open.
 */
export const LiveEventsProvider = ({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) => {
  const queryClient = useQueryClient()
  const [live, setLive] = useState(false)

  const patch = useEffectEvent((event: LiveEvent) => {
    queryClient.setQueryData<VirtualMachineList | undefined>(virtualMachineListQueryKey, current =>
      applyEventToMachines(current, event)
    )
    queryClient.setQueryData<ConsoleAutomationStates | undefined>(consoleAutomationQueryKey, current =>
      applyEventToConsoles(current, event)
    )
  })

  useEffect(() => {
    if (!enabled) return
    const stop = startLiveEventStream({
      mint: mintLiveEventStream,
      onEvent: patch,
      onStatus: status => setLive(status === 'live')
    })
    return () => {
      stop()
      setLive(false)
    }
  }, [enabled])

  useEffect(() => {
    if (!live) return
    // A query nobody observes is dropped after a while, and the events after that would have nothing to patch.
    const releases = patchedQueryKeys.map(queryKey =>
      new QueryObserver(queryClient, { queryKey, enabled: false }).subscribe(() => undefined)
    )
    return () => {
      for (const release of releases) release()
    }
  }, [live, queryClient])

  return <LiveContext value={live}>{children}</LiveContext>
}

/** Whether changes reach this tab as they happen. While they don't, a page has to ask for them. */
export const useStreamLive = () => useContext(LiveContext)

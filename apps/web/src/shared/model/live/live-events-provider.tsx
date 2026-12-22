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
import { startLiveEventStream, type LiveStreamStatus } from './live-event-stream'
import { createLiveTopics, type LiveTopics } from './live-topics'
import type { LiveEvent, LiveEventStream, LiveTopic } from '@/shared/contracts/live-events'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'

/** Short enough that a renewal without an answer is tried again before the stream's token runs out. */
const mintTimeoutMs = 7_000

const mintLiveEventStream = (signal: AbortSignal) =>
  sendBff<LiveEventStream>('/api/bff/events', {}, 'POST', AbortSignal.any([signal, AbortSignal.timeout(mintTimeoutMs)]))

/** What the stream's events patch. A snapshot fills these once per connection, so nothing else would restore them. */
const patchedQueryKeys = [virtualMachineListQueryKey, consoleAutomationQueryKey]

const StatusContext = createContext<LiveStreamStatus>('connecting')
const TopicsContext = createContext<LiveTopics | null>(null)

/**
 * The tab's one live stream. Mounted once, around the whole console, it keeps the machine list, host read states and
 * console automation states current whatever page is open, and has what else changed read again.
 */
export const LiveEventsProvider = ({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) => {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<LiveStreamStatus>('connecting')
  const [topics] = useState(() => createLiveTopics(queryClient))
  const live = status === 'live'

  const patch = useEffectEvent((event: LiveEvent) => {
    queryClient.setQueryData<VirtualMachineList | undefined>(virtualMachineListQueryKey, current =>
      applyEventToMachines(current, event)
    )
    queryClient.setQueryData<ConsoleAutomationStates | undefined>(consoleAutomationQueryKey, current =>
      applyEventToConsoles(current, event)
    )
    if (event.kind !== 'console') topics.changed('virtual-machines')
  })

  useEffect(() => {
    if (!enabled) return
    const stop = startLiveEventStream({
      mint: mintLiveEventStream,
      onEvent: patch,
      onChange: topics.changed,
      onStatus: next => {
        setStatus(next)
        // The orchestrator keeps no record of what a tab missed.
        if (next === 'live') topics.changed(null)
      }
    })
    return () => {
      stop()
      topics.stop()
      setStatus('connecting')
    }
  }, [enabled, topics])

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

  return (
    <TopicsContext value={topics}>
      <StatusContext value={status}>{children}</StatusContext>
    </TopicsContext>
  )
}

/** Whether changes reach this tab as they happen. While they don't, a page has to ask for them. */
export const useStreamLive = () => useContext(StatusContext) === 'live'

export const useStreamStatus = () => useContext(StatusContext)

/** Calls `onChange` for each change of the topic, and each time the stream is live again and may have missed one. */
export const useTopicChange = (topic: LiveTopic, onChange: () => void) => {
  const topics = useContext(TopicsContext)
  const changed = useEffectEvent(onChange)
  useEffect(() => topics?.subscribe(topic, () => changed()), [topic, topics])
}

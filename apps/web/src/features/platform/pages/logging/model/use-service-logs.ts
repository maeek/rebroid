'use client'

import { startTransition, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText, type FailureText } from '@/hooks/use-failure-text'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { defaultServiceLogTail } from '@/shared/model/platform/service-log-tail'
import { logEntryViewCache, toLogEntryViews, type LogEntryView, type LogEntryViewCache } from './log-services'
import type { ServiceLogs } from '@/shared/contracts/service-logs'
import type { EngineUnavailableReason } from '@/shared/contracts/system-resources'
import type { ContainerLogWindow } from '@/shared/model/platform/container-log-tail'

/** How often Live reads the logs again. Each read is a Docker log read per service container. */
const serviceLogFollowIntervalMs = 5_000

const noEntries: LogEntryView[] = []

type ServiceLogsFailure = { message: string; requestId?: string }

const readFailure = (failureText: FailureText, fallback: string, error: unknown): ServiceLogsFailure => {
  if (!(error instanceof ActionResultError)) return { message: failureText.message(error, fallback) }
  const { title, detail } = failureText.describe(error)
  return { message: [title, detail].filter(Boolean).join(' '), requestId: error.failure.requestId }
}

const serviceLogsUrl = (tail: number, since: ContainerLogWindow) => {
  const query = new URLSearchParams({ tail: String(tail) })
  if (since !== null) query.set('sinceSeconds', String(since))
  return `/api/bff/platform/logging/entries?${query.toString()}`
}

type LogQuery = { tail: number; since: ContainerLogWindow; nonce: number }

const queryKey = ({ tail, since, nonce }: LogQuery) => `${tail}|${since}|${nonce}`

/** Reads the service logs on mount, on Refresh, when the range changes and every few seconds while live. */
export const useServiceLogs = ({ enabled = true }: { enabled?: boolean } = {}) => {
  const failureText = useFailureText()
  const t = useTranslations('platformLogging.entries')
  const loadFailed = t('loadFailed')
  const [query, setQuery] = useState<LogQuery>({ tail: defaultServiceLogTail, since: 60 * 60, nonce: 0 })
  const [read, setRead] = useState<{ logs: ServiceLogs; entries: LogEntryView[] }>()
  // The previous read's entries, so a live update parses only the lines it has not seen.
  const entryCache = useRef<LogEntryViewCache | undefined>(undefined)
  const [settled, setSettled] = useState<{
    key: string
    failure?: ServiceLogsFailure
    unavailable?: EngineUnavailableReason
  }>()
  const [live, setLive] = useState(false)
  const key = queryKey(query)
  const pending = enabled && settled?.key !== key

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    getBff<ServiceLogs>(serviceLogsUrl(query.tail, query.since), controller.signal).then(
      result => {
        if (controller.signal.aborted) return
        if (result.unavailable) {
          // Nothing was read, so the entries of the last real read stay.
          setSettled({ key: queryKey(query), unavailable: result.unavailable })
          return
        }
        const entries = toLogEntryViews(result, entryCache.current)
        entryCache.current = logEntryViewCache(entries)
        // A large read renders in the background so the page keeps responding meanwhile.
        startTransition(() => {
          setRead({ logs: result, entries })
          setSettled({ key: queryKey(query) })
        })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setSettled({ key: queryKey(query), failure: readFailure(failureText, loadFailed, error) })
      }
    )
    return () => controller.abort()
  }, [enabled, failureText, loadFailed, query])

  const refresh = () => setQuery(current => ({ ...current, nonce: current.nonce + 1 }))

  useVisibilityAwareInterval({
    enabled: enabled && live,
    intervalMs: serviceLogFollowIntervalMs,
    task: () => {
      if (!pending) refresh()
    }
  })

  const logs = read?.logs
  const unavailable = settled?.unavailable
  return {
    logs,
    /** The entries newest first, each read as a structured record where it is one. */
    entries: read?.entries ?? noEntries,
    failure: settled?.key === key ? settled.failure : undefined,
    /** Why the container engine, which keeps the logs, was not read. Holds until a read settles otherwise. */
    unavailable,
    pending,
    loading: pending && !logs && !unavailable,
    live,
    setLive,
    tail: query.tail,
    setTail: (tail: number) => setQuery(current => ({ ...current, tail })),
    since: query.since,
    setSince: (since: ContainerLogWindow) => setQuery(current => ({ ...current, since })),
    refresh
  }
}

export type ServiceLogsController = ReturnType<typeof useServiceLogs>

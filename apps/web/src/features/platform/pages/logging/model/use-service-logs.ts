'use client'

import { useEffect, useState } from 'react'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import {
  defaultContainerLogTail,
  type ContainerLogTail,
  type ContainerLogWindow
} from '@/shared/model/platform/container-log-tail'
import type { ServiceLogs } from '@/shared/contracts/service-logs'

/** How often Live reads the logs again. Each read is a Docker log read per service container. */
const serviceLogFollowIntervalMs = 5_000

type ServiceLogsFailure = { message: string; requestId?: string }

const readFailure = (error: unknown): ServiceLogsFailure =>
  error instanceof ActionResultError
    ? { message: error.failure.message, requestId: error.failure.requestId }
    : { message: getDisplayErrorMessage(error, 'Could not load service logs.') }

const serviceLogsUrl = (tail: ContainerLogTail, since: ContainerLogWindow) => {
  const query = new URLSearchParams({ tail: String(tail) })
  if (since !== null) query.set('sinceSeconds', String(since))
  return `/api/bff/platform/logging/entries?${query.toString()}`
}

type LogQuery = { tail: ContainerLogTail; since: ContainerLogWindow; nonce: number }

const queryKey = ({ tail, since, nonce }: LogQuery) => `${tail}|${since}|${nonce}`

/** Reads the service logs on mount, on Refresh, when the range changes and every few seconds while live. */
export const useServiceLogs = ({ enabled = true }: { enabled?: boolean } = {}) => {
  const [query, setQuery] = useState<LogQuery>({ tail: defaultContainerLogTail, since: 60 * 60, nonce: 0 })
  const [logs, setLogs] = useState<ServiceLogs>()
  const [settled, setSettled] = useState<{ key: string; failure?: ServiceLogsFailure }>()
  const [live, setLive] = useState(false)
  const key = queryKey(query)
  const pending = enabled && settled?.key !== key

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    getBff<ServiceLogs>(serviceLogsUrl(query.tail, query.since), controller.signal).then(
      result => {
        if (controller.signal.aborted) return
        setLogs(result)
        setSettled({ key: queryKey(query) })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setSettled({ key: queryKey(query), failure: readFailure(error) })
      }
    )
    return () => controller.abort()
  }, [enabled, query])

  const refresh = () => setQuery(current => ({ ...current, nonce: current.nonce + 1 }))

  useVisibilityAwareInterval({
    enabled: enabled && live,
    intervalMs: serviceLogFollowIntervalMs,
    task: () => {
      if (!pending) refresh()
    }
  })

  return {
    logs,
    failure: settled?.key === key ? settled.failure : undefined,
    pending,
    loading: pending && !logs,
    live,
    setLive,
    tail: query.tail,
    setTail: (tail: ContainerLogTail) => setQuery(current => ({ ...current, tail })),
    since: query.since,
    setSince: (since: ContainerLogWindow) => setQuery(current => ({ ...current, since })),
    refresh
  }
}

export type ServiceLogsController = ReturnType<typeof useServiceLogs>

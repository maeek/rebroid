'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { redroidViewerRefreshIntervalMs } from '@/features/applications/viewer/display/display-viewer-startup'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { recordViewerActivityAction } from '@/server/orchestrator/applications/actions/runtime/viewer-actions'

const keepaliveIntervalMs = 30_000

export const ViewerActivityKeepalive = ({
  applicationId,
  runtimeKey
}: {
  applicationId: string
  runtimeKey?: string
}) =>
  runtimeKey ? (
    <ViewerActivityTimer
      key={runtimeKey}
      applicationId={applicationId}
      runtimeKey={runtimeKey}
    />
  ) : null

const ViewerActivityTimer = ({ applicationId, runtimeKey }: { applicationId: string; runtimeKey: string }) => {
  useVisibilityAwareInterval({
    immediate: true,
    intervalMs: keepaliveIntervalMs,
    stopOnError: true,
    task: async () => {
      const result = await recordViewerActivityAction(applicationId, runtimeKey).catch(() => null)
      if (result && !result.ok && result.error.status && result.error.status < 500 && result.error.status !== 429) {
        throw new Error(result.error.message)
      }
    }
  })

  return null
}

/** Refreshes the page until the startup deadline; a new deadline restarts the timer. */
export const ViewerStartupRefresh = ({ deadlineAt }: { deadlineAt: string }) => (
  <ViewerStartupRefreshTimer
    key={deadlineAt}
    deadlineMs={Date.parse(deadlineAt)}
  />
)

const ViewerStartupRefreshTimer = ({ deadlineMs }: { deadlineMs: number }) => {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()

  useVisibilityAwareInterval({
    enabled: !Number.isNaN(deadlineMs),
    intervalMs: redroidViewerRefreshIntervalMs,
    // A task that throws stops the timer once the deadline passes.
    stopOnError: true,
    task: () => {
      if (Date.now() >= deadlineMs) throw new Error('Viewer startup deadline passed.')
      // router.refresh() returns at once, so a slow render would otherwise stack another full refresh every tick.
      if (refreshing) return
      startRefresh(() => {
        router.refresh()
      })
    }
  })

  return null
}

'use client'

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { startPlatformContainerUpdatesAction } from '@/server/orchestrator/platform/container-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { bulkFailure } from '@/shared/actions/bulk-action-results'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'
import type { DockerResourceRef, PlatformContainerUpdate } from '@/shared/contracts/platform'

const pollMs = 1_500

export type ContainerUpdateTarget = DockerResourceRef & { name: string }
export type ContainerUpdatePhase = PlatformContainerUpdate['phase']

interface RunningUpdate {
  target: ContainerUpdateTarget
  jobId: string
  phase: ContainerUpdatePhase
}

/** The job is unknown, or this account may no longer ask. Asking again changes nothing. */
const isFinal = (error: unknown) =>
  error instanceof ActionResultError && ['not_found', 'unauthenticated', 'forbidden'].includes(error.failure.code ?? '')

const readUpdate = ({ target, jobId }: RunningUpdate, signal: AbortSignal) =>
  getBff<PlatformContainerUpdate>(
    `/api/bff/platform/container-updates/${encodeURIComponent(jobId)}?host=${encodeURIComponent(target.hostId)}`,
    signal
  )

/**
 * Updates containers and follows them until they end. The work is done on the host, so it goes on when the page is
 * left. `onEnded` runs for each one, whatever came of it.
 */
export const useContainerUpdates = (
  onEnded: (target: ContainerUpdateTarget, update: PlatformContainerUpdate | null) => void
) => {
  const t = useTranslations('platform.containers.updates')
  const failureText = useFailureText()
  const [running, setRunning] = useState<RunningUpdate[]>([])
  /** Those that went well since the last time nothing was running, for one message about all of them. */
  const updated = useRef<string[]>([])

  const end = (one: RunningUpdate, update: PlatformContainerUpdate | null) => {
    const { name } = one.target
    if (update?.phase === 'updated') {
      updated.current.push(name)
      if (update.message) toast({ title: t('leftover', { name }), description: update.message, variant: 'warning' })
    } else if (update?.phase === 'unchanged') toast({ title: t('unchanged', { name }) })
    else if (update?.phase === 'restored')
      toast({ title: t('restored', { name }), description: update.message ?? undefined, variant: 'danger' })
    else
      toast({
        title: t(update ? 'failed' : 'lost', { name }),
        description: update ? (update.message ?? undefined) : t('lostDescription'),
        variant: 'danger'
      })
    onEnded(one.target, update)
  }

  const poll = useEffectEvent(async (signal: AbortSignal) => {
    const answers = await Promise.all(
      running.map(async one => {
        try {
          return { one, update: await readUpdate(one, signal) }
        } catch (error) {
          // A silent host may answer next time.
          return { one, update: isFinal(error) ? null : undefined }
        }
      })
    )
    if (signal.aborted) return
    const phases = new Map<string, ContainerUpdatePhase>()
    const ended = new Set<string>()
    for (const { one, update } of answers) {
      if (update === undefined) continue
      if (update && !['updated', 'unchanged', 'restored', 'failed'].includes(update.phase))
        phases.set(one.jobId, update.phase)
      else {
        ended.add(one.jobId)
        end(one, update)
      }
    }
    const names = updated.current
    if (ended.size === running.length && names.length > 0) {
      toast({
        title: names.length === 1 ? t('updated', { name: names[0] }) : t('updatedMany', { count: names.length }),
        variant: 'success'
      })
      updated.current = []
    }
    setRunning(current =>
      current
        .filter(({ jobId }) => !ended.has(jobId))
        .map(one => ({ ...one, phase: phases.get(one.jobId) ?? one.phase }))
    )
  })

  const isRunning = running.length > 0
  useEffect(() => {
    if (!isRunning) return
    const watch = new AbortController()
    let timer: number | undefined
    const next = () => {
      timer = window.setTimeout(
        () =>
          void poll(watch.signal).then(() => {
            if (!watch.signal.aborted) next()
          }),
        pollMs
      )
    }
    next()
    return () => {
      watch.abort()
      window.clearTimeout(timer)
    }
  }, [isRunning])

  /** Reports what could not be started, and never fails. */
  const start = async (targets: readonly ContainerUpdateTarget[]) => {
    const results = await runBulkItems(targets, items =>
      startPlatformContainerUpdatesAction(items.map(({ hostId, id }) => ({ hostId, id })))
    )
    const started: RunningUpdate[] = []
    results.forEach((result, index) => {
      const target = targets[index]
      const failure = bulkFailure(result)
      if (failure)
        toast({
          title: t('failed', { name: target.name }),
          ...failureText.toastFields(failure.error),
          variant: 'danger'
        })
      else if ('ok' in result && result.ok) started.push({ target, jobId: result.data.id, phase: 'queued' })
    })
    setRunning(current => [...current.filter(({ jobId }) => !started.some(one => one.jobId === jobId)), ...started])
  }

  // Stable while nothing changes, because the columns of the list are made from it.
  const phases = useMemo(() => new Map(running.map(({ target, phase }) => [dockerRowId(target), phase])), [running])

  return {
    start,
    /** The phase of each running update, by the row of its container. */
    phases
  }
}

'use client'

import { useEffect, useEffectEvent, useMemo, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { startPlatformContainerUpdatesAction } from '@/server/orchestrator/platform/container-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { bulkFailure } from '@/shared/actions/bulk-action-results'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'
import {
  addContainerJobs,
  endContainerJob,
  setContainerJobPhase,
  useContainerJobs,
  type ContainerJob,
  type ContainerJobPhase,
  type ContainerJobTarget
} from './container-jobs'
import type { PlatformContainerUpdate } from '@/shared/contracts/platform'

const pollMs = 1_500

export type ContainerUpdateTarget = ContainerJobTarget
export type ContainerUpdatePhase = ContainerJobPhase

/** The job is unknown, or this account may no longer ask. Asking again changes nothing. */
const isFinal = (error: unknown) =>
  error instanceof ActionResultError && ['not_found', 'unauthenticated', 'forbidden'].includes(error.failure.code ?? '')

const readUpdate = ({ target, jobId }: ContainerJob, signal: AbortSignal) =>
  getBff<PlatformContainerUpdate>(
    `/api/bff/platform/container-updates/${encodeURIComponent(jobId)}?host=${encodeURIComponent(target.hostId)}`,
    signal
  )

/**
 * Updates containers and follows them until they end, and follows edits, which the host does in the same way. The work
 * is done on the host, so it goes on when the page is left, and the next page that uses this follows it further.
 * `onEnded` runs for each one, whatever came of it. It answers `shown` when the page says itself what came of it.
 */
export const useContainerUpdates = (
  onEnded: (target: ContainerUpdateTarget, update: PlatformContainerUpdate | null) => 'shown' | void
) => {
  const t = useTranslations('platform.containers.updates')
  const tEdit = useTranslations('platformContainerEdit.ended')
  const failureText = useFailureText()
  const running = useContainerJobs()
  /** Those that went well since the last time nothing was running, for one message about all of them. */
  const updated = useRef<string[]>([])

  const tellEdit = (name: string, update: PlatformContainerUpdate | null) => {
    const description = update?.message ?? undefined
    if (update?.phase === 'updated')
      toast({
        title: tEdit(description ? 'leftover' : 'updated', { name }),
        description,
        variant: description ? 'warning' : 'success'
      })
    else if (update)
      toast({
        title: tEdit(update.phase === 'restored' ? 'restored' : 'failed', { name }),
        description,
        variant: 'danger'
      })
    else toast({ title: tEdit('lost', { name }), description: tEdit('lostDescription'), variant: 'danger' })
  }

  const tellUpdate = (name: string, update: PlatformContainerUpdate | null) => {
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
  }

  const end = (job: ContainerJob, update: PlatformContainerUpdate | null) => {
    if (!endContainerJob(job, update?.phase === 'updated' ? update.containerId : null)) return
    if (onEnded(job.target, update) === 'shown') return
    if (job.kind === 'edit') tellEdit(job.target.name, update)
    else tellUpdate(job.target.name, update)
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
    let ended = 0
    for (const { one, update } of answers) {
      if (update === undefined) continue
      if (update && !['updated', 'unchanged', 'restored', 'failed'].includes(update.phase))
        setContainerJobPhase(one.jobId, update.phase)
      else {
        ended += 1
        end(one, update)
      }
    }
    const names = updated.current
    if (ended === running.length && names.length > 0) {
      toast({
        title: names.length === 1 ? t('updated', { name: names[0] }) : t('updatedMany', { count: names.length }),
        variant: 'success'
      })
      updated.current = []
    }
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
    const started: Parameters<typeof addContainerJobs>[0][number][] = []
    results.forEach((result, index) => {
      const target = targets[index]
      const failure = bulkFailure(result)
      if (failure)
        toast({
          title: t('failed', { name: target.name }),
          ...failureText.toastFields(failure.error),
          variant: 'danger'
        })
      else if ('ok' in result && result.ok) started.push({ kind: 'update', target, jobId: result.data.id })
    })
    addContainerJobs(started)
  }

  /** Follows an edit that has been started. */
  const followEdit = (target: ContainerUpdateTarget, jobId: string) =>
    addContainerJobs([{ kind: 'edit', target, jobId }])

  // Stable while nothing changes, because the columns of the list are made from it.
  const phases = useMemo(() => new Map(running.map(({ target, phase }) => [dockerRowId(target), phase])), [running])

  return {
    start,
    followEdit,
    /** The phase of each running update and edit, by the row of its container. */
    phases,
    running
  }
}

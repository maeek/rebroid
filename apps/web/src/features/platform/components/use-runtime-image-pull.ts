'use client'

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { pullPlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { fullImageReference } from '@/shared/model/runtime-image/image-reference'
import { unconfirmedImagePull } from './runtime-image-pull-notice'
import type { ImagePullProgress, PlatformImagePull } from '@/shared/contracts/platform'

const pollMs = 1_500

const failedPull: ActionError = {
  code: 'upstream_error',
  message: 'Check the image reference and registry access, then try again.',
  messageKey: 'platform.imagePull.failedMessage',
  requestId: ''
}

export interface ImagePullRequest {
  hostId: string
  registry: 'docker-hub' | 'custom' | 'from-reference'
  /** As a person wrote it, or as Docker lists it. */
  image: string
}

export type ImagePullPhase = 'submitting' | PlatformImagePull['phase']

export interface FollowedImagePull extends ImagePullRequest {
  key: string
  phase: ImagePullPhase
  /** The job on the host, and the image that had the name before it. */
  job: { id: string; replacesId?: string } | null
  /** The last try to read the progress failed, and another one follows. */
  stale: boolean
  /** Why it ended with `failed`. */
  failure: ActionError | null
  /** How many containers stay on the old image after the pull. */
  oldContainers: number
}

/** Names a pull. The same image on the same host is pulled once at a time, however its name is written. */
export const imagePullKey = (hostId: string, image: string) => `${hostId}/${fullImageReference(image)}`

const isRunning = ({ phase }: FollowedImagePull) => phase !== 'pulled' && phase !== 'failed'

const newPull = (request: ImagePullRequest): FollowedImagePull => ({
  ...request,
  key: imagePullKey(request.hostId, request.image),
  phase: 'submitting',
  job: null,
  stale: false,
  failure: null,
  oldContainers: 0
})

const failedWith = (pull: FollowedImagePull, failure: ActionError): FollowedImagePull => ({
  ...pull,
  phase: 'failed',
  stale: false,
  failure
})

/** The job is unknown, or this account may no longer ask. Asking again changes nothing. */
const isFinal = (error: unknown): error is ActionResultError =>
  error instanceof ActionResultError && ['not_found', 'unauthenticated', 'forbidden'].includes(error.failure.code)

const readProgress = ({ job }: FollowedImagePull, signal: AbortSignal) => {
  const query = job?.replacesId ? `?replaces=${encodeURIComponent(job.replacesId)}` : ''
  return getBff<ImagePullProgress>(`/api/bff/platform/image-pulls/${encodeURIComponent(job?.id ?? '')}${query}`, signal)
}

/**
 * Pulls images and follows them until they end, several at once. The work is done on the host, so it goes on when the
 * page is left. `onPulled` runs after each one that went well.
 *
 * What a person still has to know stays in `pulls`: a pull that runs or failed, and one that left containers on the old
 * image.
 */
export const useRuntimeImagePulls = (onPulled: () => void) => {
  const t = useTranslations('platform.imagePull')
  const [pulls, setPulls] = useState<FollowedImagePull[]>([])
  const inFlight = useRef(new Set<string>())

  /** A pull that is there already keeps its place. */
  const put = (pull: FollowedImagePull) =>
    setPulls(current =>
      current.some(({ key }) => key === pull.key)
        ? current.map(one => (one.key === pull.key ? pull : one))
        : [...current, pull]
    )

  /** What a pull becomes with an answer about it, or null once there is nothing more to say. */
  const next = (pull: FollowedImagePull, { image, phase, replaced }: ImagePullProgress): FollowedImagePull | null => {
    if (phase === 'failed') return failedWith(pull, failedPull)
    if (phase !== 'pulled') return { ...pull, phase, stale: false }
    const oldContainers = replaced?.containers ?? 0
    const name = pull.image || image
    toast({
      title: t(replaced?.newer === false ? 'unchanged' : 'pulled', { name }),
      description: oldContainers > 0 ? t('oldContainers', { count: oldContainers }) : undefined,
      variant: 'success'
    })
    return oldContainers > 0 ? { ...pull, phase, stale: false, oldContainers } : null
  }

  // An answer can come after the page has rendered again.
  const pulled = useEffectEvent(onPulled)

  const poll = useEffectEvent(async (signal: AbortSignal) => {
    const answers = await Promise.all(
      pulls
        .filter(pull => pull.job && isRunning(pull))
        .map(async pull => {
          try {
            return { pull, progress: await readProgress(pull, signal) }
          } catch (error) {
            return { pull, error }
          }
        })
    )
    if (signal.aborted) return
    const changed = new Map<string, FollowedImagePull | null>()
    for (const { pull, progress, error } of answers) {
      let update: FollowedImagePull | null = { ...pull, stale: true }
      if (progress) {
        update = next(pull, progress)
        if (progress.phase === 'pulled') pulled()
      } else if (isFinal(error))
        update = failedWith(pull, { ...unconfirmedImagePull, requestId: error.failure.requestId })
      if (!update || !isRunning(update)) inFlight.current.delete(pull.key)
      changed.set(pull.key, update)
    }
    setPulls(current =>
      current.flatMap(pull => {
        const update = changed.get(pull.key)
        return update === undefined ? pull : (update ?? [])
      })
    )
  })

  const following = pulls.some(pull => pull.job !== null && isRunning(pull))
  useEffect(() => {
    if (!following) return
    const watch = new AbortController()
    let timer: number | undefined
    const follow = async () => {
      await poll(watch.signal)
      if (!watch.signal.aborted) timer = window.setTimeout(() => void follow(), pollMs)
    }
    void follow()
    return () => {
      watch.abort()
      window.clearTimeout(timer)
    }
  }, [following])

  /** Starts a pull that a form asks for, and answers why it was refused, for the form to show. */
  const request = async (wanted: ImagePullRequest): Promise<ActionError | null> => {
    const pull = newPull(wanted)
    if (inFlight.current.has(pull.key)) return null
    inFlight.current.add(pull.key)
    let failure = unconfirmedImagePull
    try {
      const result = await pullPlatformImageAction(wanted.registry, wanted.image, wanted.hostId)
      if (result.ok) {
        const { id, phase, replacesId } = result.data
        put({ ...pull, phase, job: { id, replacesId } })
        return null
      }
      failure = result.error
    } catch {
      // The answer was lost, so it may run.
    }
    inFlight.current.delete(pull.key)
    return failure
  }

  /** Starts a pull at once. Whatever comes of it shows in `pulls`. */
  const pull = async (wanted: ImagePullRequest) => {
    const started = newPull(wanted)
    if (inFlight.current.has(started.key)) return
    put(started)
    const failure = await request(wanted)
    if (failure) put(failedWith(started, failure))
  }

  // Stable while nothing changes, because the cells of the list are made from it.
  const phases = useMemo(() => new Map(pulls.filter(isRunning).map(({ key, phase }) => [key, phase])), [pulls])

  return {
    pulls,
    /** The phase of each running pull, by `imagePullKey`. */
    phases,
    request,
    pull,
    dismiss: (key: string) => setPulls(current => current.filter(one => one.key !== key))
  }
}

export type RuntimeImagePulls = ReturnType<typeof useRuntimeImagePulls>

/** The pulls of a page about one image, which shows the last of them. */
export const useRuntimeImagePull = (onPulled: () => void) => {
  const t = useTranslations('platform.imagePull')
  const { pulls, pull } = useRuntimeImagePulls(onPulled)
  const last = pulls.at(-1)
  return {
    start: (registry: ImagePullRequest['registry'], image: string, hostId: string) => pull({ registry, image, hostId }),
    failure: last?.failure ?? null,
    pending: last !== undefined && isRunning(last),
    status: t(`phase.${last?.phase ?? 'submitting'}`),
    stale: last?.stale ?? false
  }
}

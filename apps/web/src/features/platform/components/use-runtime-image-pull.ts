'use client'

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { pullPlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { shortImageReference } from '@/shared/model/runtime-image/image-display-name'
import { fullImageReference } from '@/shared/model/runtime-image/image-reference'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { unconfirmedImagePull, useImagePullFailure } from './runtime-image-pull-notice'
import type { DockerHostsRead, ImagePullProgress, PlatformImagePull } from '@/shared/contracts/platform'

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

export type ImagePullPhase = 'submitting' | Exclude<PlatformImagePull['phase'], 'pulled' | 'failed'>

export interface FollowedImagePull extends ImagePullRequest {
  key: string
  phase: ImagePullPhase
  /** The job on the host, and the image that had the name before it. */
  job: { id: string; replacesId?: string } | null
  /** The last try to read the progress failed, and another one follows. */
  stale: boolean
}

/** Names a pull. The same image on the same host is pulled once at a time, however its name is written. */
export const imagePullKey = (hostId: string, image: string) => `${hostId}/${fullImageReference(image)}`

const newPull = (request: ImagePullRequest): FollowedImagePull => ({
  ...request,
  key: imagePullKey(request.hostId, request.image),
  phase: 'submitting',
  job: null,
  stale: false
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
 * `pulls` holds those that run. A toast says how each one ended, with what to do next: try again, or see the containers
 * that stay on the old image. It names the host when there are several.
 */
export const useRuntimeImagePulls = (onPulled: () => void, hosts: DockerHostsRead['hosts'] = []) => {
  const t = useTranslations('platform.imagePull')
  const tCommon = useTranslations('common.actions')
  const router = useRouter()
  const describeFailure = useImagePullFailure()
  const [pulls, setPulls] = useState<FollowedImagePull[]>([])
  const inFlight = useRef(new Set<string>())

  /** A pull that is there already keeps its place. */
  const put = (pull: FollowedImagePull) =>
    setPulls(current =>
      current.some(({ key }) => key === pull.key)
        ? current.map(one => (one.key === pull.key ? pull : one))
        : [...current, pull]
    )

  const hostDetail = (hostId: string) => {
    const host = hosts.length > 1 ? hosts.find(({ id }) => id === hostId) : undefined
    return host && t('onAgent', { name: host.name })
  }

  const announcePulled = (pull: FollowedImagePull, { image, replaced }: ImagePullProgress) => {
    const oldContainers = replaced?.containers ?? 0
    const replacesId = pull.job?.replacesId
    toast({
      title: t(replaced?.newer === false ? 'unchanged' : 'pulled', { name: shortImageReference(pull.image || image) }),
      description: oldContainers > 0 ? t('oldContainers', { count: oldContainers }) : undefined,
      detail: hostDetail(pull.hostId),
      variant: 'success',
      action:
        oldContainers > 0 && replacesId
          ? {
              label: t('showContainers'),
              onClick: () =>
                router.push(
                  withQuery(pagePath('/admin/docker/containers'), {
                    image: replacesId,
                    host: hosts.length > 1 ? pull.hostId : undefined
                  })
                )
            }
          : undefined
    })
  }

  const announceFailure = ({ hostId, registry, image }: FollowedImagePull, failure: ActionError) => {
    const { unconfirmed, description } = describeFailure(failure)
    toast({
      title: t(unconfirmed ? 'unconfirmedNamed' : 'failedNamed', { name: shortImageReference(image) }),
      description,
      detail: hostDetail(hostId),
      requestId: failure.requestId || undefined,
      variant: 'danger',
      // It may still run, so nothing offers to start it twice.
      action: unconfirmed
        ? undefined
        : { label: tCommon('retry'), onClick: () => void startPull({ hostId, registry, image }) }
    })
  }

  /** Says how a pull ended when the answer about it says so. Otherwise returns the pull as it is now. */
  const next = (pull: FollowedImagePull, progress: ImagePullProgress): FollowedImagePull | null => {
    const { phase } = progress
    if (phase === 'failed') {
      announceFailure(pull, failedPull)
      return null
    }
    if (phase === 'pulled') {
      announcePulled(pull, progress)
      return null
    }
    return { ...pull, phase, stale: false }
  }

  // An answer can come after the page has rendered again.
  const pulled = useEffectEvent(onPulled)

  const poll = useEffectEvent(async (signal: AbortSignal) => {
    const answers = await Promise.all(
      pulls
        .filter(pull => pull.job)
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
      } else if (isFinal(error)) {
        announceFailure(pull, { ...unconfirmedImagePull, requestId: error.failure.requestId })
        update = null
      }
      if (!update) inFlight.current.delete(pull.key)
      changed.set(pull.key, update)
    }
    setPulls(current =>
      current.flatMap(pull => {
        const update = changed.get(pull.key)
        return update === undefined ? pull : (update ?? [])
      })
    )
  })

  const following = pulls.some(pull => pull.job !== null)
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
      const result = await pullPlatformImageAction({
        registry: wanted.registry,
        draft: wanted.image,
        hostId: wanted.hostId
      })
      if (result.ok) {
        const { id, phase, replacesId } = result.data
        // One that has ended already is announced by the first read, which knows what it replaced.
        const ended = phase === 'pulled' || phase === 'failed'
        put({ ...pull, phase: ended ? pull.phase : phase, job: { id, replacesId } })
        return null
      }
      failure = result.error
    } catch {
      // The answer was lost, so it may run.
    }
    inFlight.current.delete(pull.key)
    return failure
  }

  /** Starts a pull at once. Whatever comes of it is said in a toast. */
  async function startPull(wanted: ImagePullRequest) {
    const started = newPull(wanted)
    if (inFlight.current.has(started.key)) return
    put(started)
    const failure = await request(wanted)
    if (!failure) return
    setPulls(current => current.filter(({ key }) => key !== started.key))
    announceFailure(started, failure)
  }

  // Stable while nothing changes, because the cells of the list are made from it.
  const phases = useMemo(() => new Map(pulls.map(({ key, phase }) => [key, phase])), [pulls])

  return {
    pulls,
    /** The phase of each running pull, by `imagePullKey`. */
    phases,
    request,
    pull: startPull
  }
}

export type RuntimeImagePulls = ReturnType<typeof useRuntimeImagePulls>

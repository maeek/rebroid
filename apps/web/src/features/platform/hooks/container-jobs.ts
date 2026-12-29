import { useSyncExternalStore } from 'react'
import type { DockerResourceRef, PlatformContainerUpdate } from '@/shared/contracts/platform'

export type ContainerJobTarget = DockerResourceRef & { name: string }
export type ContainerJobPhase = PlatformContainerUpdate['phase']

/** A container that a host replaces now: with a newer image, or with other settings. */
export interface ContainerJob {
  jobId: string
  kind: 'update' | 'edit'
  target: ContainerJobTarget
  phase: ContainerJobPhase
  startedAt: number
}

/** Leads from a container to the one that took its place. */
interface Replaced extends DockerResourceRef {
  newId: string
}

interface Stored {
  jobs: readonly ContainerJob[]
  replaced: readonly Replaced[]
}

/** The tab keeps the jobs it started, so that another page, or the same one after a reload, goes on following them. */
const storageKey = 'rebroid-container-jobs'
/** A host forgets a job long before this. */
const forgottenAfterMs = 60 * 60 * 1000
const keptReplaced = 50

const nothing: Stored = { jobs: [], replaced: [] }
const listeners = new Set<() => void>()
let last = { raw: null as string | null, stored: nothing }

const parse = (raw: string | null): Stored => {
  try {
    const { jobs, replaced } = JSON.parse(raw ?? 'null') as Stored
    return Array.isArray(jobs) && Array.isArray(replaced) ? { jobs, replaced } : nothing
  } catch {
    return nothing
  }
}

const read = (): Stored => {
  try {
    const raw = window.sessionStorage.getItem(storageKey)
    // The same object while nothing changes, as React asks of a store.
    if (raw !== last.raw) last = { raw, stored: parse(raw) }
  } catch {
    // Without storage, what this page knows itself has to do.
  }
  return last.stored
}

const write = (stored: Stored) => {
  const raw = JSON.stringify(stored)
  last = { raw, stored }
  try {
    window.sessionStorage.setItem(storageKey, raw)
  } catch {
    // Storage can be full or disabled. The jobs are then followed until the page is loaded again.
  }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useContainerJobs = () =>
  useSyncExternalStore(
    subscribe,
    () => read().jobs,
    () => nothing.jobs
  )

export const addContainerJobs = (added: readonly Omit<ContainerJob, 'phase' | 'startedAt'>[]) => {
  const { jobs, replaced } = read()
  const startedAt = Date.now()
  write({
    jobs: [
      ...jobs.filter(
        job => startedAt - job.startedAt < forgottenAfterMs && !added.some(one => one.jobId === job.jobId)
      ),
      ...added.map(job => ({ ...job, phase: 'queued' as const, startedAt }))
    ],
    replaced
  })
}

export const setContainerJobPhase = (jobId: string, phase: ContainerJobPhase) => {
  const { jobs, replaced } = read()
  if (jobs.some(job => job.jobId === jobId && job.phase !== phase))
    write({ jobs: jobs.map(job => (job.jobId === jobId ? { ...job, phase } : job)), replaced })
}

/** Whether the job was still there: two pages can see the same end while one gives way to the other. */
export const endContainerJob = ({ jobId, target }: ContainerJob, newId: string | null) => {
  const { jobs, replaced } = read()
  if (!jobs.some(job => job.jobId === jobId)) return false
  const { hostId, id } = target
  write({
    jobs: jobs.filter(job => job.jobId !== jobId),
    replaced: newId && newId !== id ? [...replaced, { hostId, id, newId }].slice(-keptReplaced) : replaced
  })
  return true
}

/** The container that took the place of this one in this tab, through every replacement since. */
export const useReplacedContainer = ({ hostId, id }: DockerResourceRef) => {
  const newestId = () => {
    let newest = id
    for (const one of read().replaced) if (one.hostId === hostId && one.id === newest) newest = one.newId
    return newest === id ? null : newest
  }
  return useSyncExternalStore(subscribe, newestId, () => null)
}

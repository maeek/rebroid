'use client'

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { storeChoice, useStoredText } from '@/hooks/use-stored-choice'
import { getBff } from '@/lib/http/bff'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import type { Job, JobDetails, Jobs } from '@/shared/contracts/jobs'

const jobsQueryKey = ['jobs'] as const
const seenKey = 'rebroid.jobs-seen-at'

/** What runs and what ended lately. Only administrators may read it. */
export const useJobs = (enabled: boolean) =>
  useQuery({
    queryKey: jobsQueryKey,
    queryFn: ({ signal }) => getBff<Jobs>('/api/bff/jobs', signal),
    ...useLiveQueryOptions(['jobs'], 15_000),
    // Left out while on, because a preview of the console turns all queries off by default.
    ...(!enabled && { enabled })
  })

/** When this browser last looked at the jobs, and a way to say that it did. What ended before the first visit is no news. */
export const useJobsSeen = (enabled: boolean) => {
  const stored = Number(useStoredText(seenKey)) || null
  const markSeen = () => {
    if (enabled) storeChoice(seenKey, String(Date.now()))
  }
  useEffect(() => {
    // The stored value reads as null while the page hydrates, so the storage itself decides.
    if (enabled && stored === null && !readStored()) storeChoice(seenKey, String(Date.now()))
  }, [enabled, stored])
  return { seenAt: stored, markSeen }
}

const readStored = () => {
  try {
    return window.localStorage.getItem(seenKey)
  } catch {
    return null
  }
}

/** The jobs before the first page, which a person asks for one page at a time. */
export const useEarlierJobs = (latest: Jobs | undefined) => {
  const client = useQueryClient()
  const [earlier, setEarlier] = useState<{ jobs: Job[]; hasMore: boolean } | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')
  // The latest page moves on while the earlier ones stay, so all that was shown is kept.
  const jobs = [
    ...new Map([...(earlier?.jobs ?? []), ...(latest?.ended ?? [])].map(job => [job.id, job])).values()
  ].sort((left, right) => Date.parse(right.endedAt ?? right.startedAt) - Date.parse(left.endedAt ?? left.startedAt))
  const load = async () => {
    const last = jobs.at(-1)
    if (!last || state === 'loading') return
    setState('loading')
    try {
      const page = await client.fetchQuery({
        queryKey: [...jobsQueryKey, 'before', last.id],
        queryFn: ({ signal }) => getBff<Jobs>(`/api/bff/jobs?${new URLSearchParams({ before: last.id })}`, signal)
      })
      setEarlier({ jobs: [...jobs, ...page.ended], hasMore: page.hasMore })
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return { jobs, hasMore: earlier?.hasMore ?? latest?.hasMore ?? false, state, load }
}

/** One job with its lines, read again while it goes on. */
export const useJobDetails = (id: string) =>
  useQuery({
    queryKey: [...jobsQueryKey, 'details', id],
    queryFn: ({ signal }) => getBff<JobDetails>(`/api/bff/jobs/${encodeURIComponent(id)}`, signal),
    ...useLiveQueryOptions(['jobs'], 5_000)
  })

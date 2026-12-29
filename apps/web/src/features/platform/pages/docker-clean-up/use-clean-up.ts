'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getBff, sendBff } from '@/lib/http/bff'
import { choiceOf } from './clean-up-amounts'
import type {
  DockerCleanUpPreview,
  DockerCleanUpRun,
  DockerCleanUpSettings
} from '@rebroid/core/contracts/docker-clean-up'

const url = '/api/bff/platform/docker-clean-up'
const runKey = ['platform', 'docker-clean-up', 'run'] as const

/** What is unused by the saved settings, and the clean-up that a person started, here or in another tab. */
export const useCleanUp = (settings: DockerCleanUpSettings, enabled: boolean) => {
  const queries = useQueryClient()
  const run = useQuery({
    queryKey: runKey,
    queryFn: ({ signal }) => getBff<DockerCleanUpRun>(`${url}/run`, signal),
    enabled,
    refetchInterval: query => (query.state.data?.state === 'running' ? 1_500 : false)
  })
  const running = run.data?.state === 'running'
  // The outcome of a clean-up from before this page opened is old news.
  const [watched, setWatched] = useState(false)
  if (running && !watched) setWatched(true)

  // A finished clean-up and saved settings each make another list.
  const preview = useQuery({
    queryKey: ['platform', 'docker-clean-up', 'preview', settings, run.data?.finishedAt ?? null] as const,
    queryFn: ({ signal }) => getBff<DockerCleanUpPreview>(`${url}/preview`, signal),
    enabled: enabled && run.isFetched && !running,
    gcTime: 0,
    refetchOnWindowFocus: false
  })

  return {
    preview: running ? null : (preview.data ?? null),
    previewFailed: preview.isError,
    retryPreview: () => void preview.refetch(),
    run: watched ? run.data : undefined,
    running,
    start: async (confirmed: DockerCleanUpPreview) => {
      queries.setQueryData(runKey, await sendBff<DockerCleanUpRun>(`${url}/run`, choiceOf(confirmed), 'POST'))
    }
  }
}

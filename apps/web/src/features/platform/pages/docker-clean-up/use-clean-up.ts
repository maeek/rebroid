'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getBff, sendBff } from '@/lib/http/bff'
import { choiceOf } from './clean-up-amounts'
import type {
  DockerCleanUpPreview,
  DockerCleanUpRun,
  DockerCleanUpSettings
} from '@rebroid/core/contracts/docker-clean-up'

const urlOf = (what: 'preview' | 'run', hostId: string) =>
  `/api/bff/platform/docker-clean-up/${what}?${new URLSearchParams({ host: hostId })}`
const runKeyOf = (hostId: string) => ['platform', 'docker-clean-up', 'run', hostId] as const

/** What is unused on a host by the saved settings, and the clean-up that a person started, here or in another tab. */
export const useCleanUp = (hostId: string, settings: DockerCleanUpSettings, enabled: boolean) => {
  const queries = useQueryClient()
  const run = useQuery({
    queryKey: runKeyOf(hostId),
    queryFn: ({ signal }) => getBff<DockerCleanUpRun>(urlOf('run', hostId), signal),
    enabled,
    refetchInterval: query => (query.state.data?.state === 'running' ? 1_500 : false)
  })
  const running = run.data?.state === 'running'

  // A finished clean-up and saved settings each make another list.
  const preview = useQuery({
    queryKey: ['platform', 'docker-clean-up', 'preview', hostId, settings, run.data?.finishedAt ?? null] as const,
    queryFn: ({ signal }) => getBff<DockerCleanUpPreview>(urlOf('preview', hostId), signal),
    enabled: enabled && run.isFetched && !running,
    gcTime: 0,
    refetchOnWindowFocus: false
  })

  return {
    preview: running ? null : (preview.data ?? null),
    previewFailed: preview.isError,
    retryPreview: () => void preview.refetch(),
    run: run.data,
    running,
    /** On the host that was confirmed with it. */
    start: async (confirmedHostId: string, confirmed: DockerCleanUpPreview) => {
      queries.setQueryData(
        runKeyOf(confirmedHostId),
        await sendBff<DockerCleanUpRun>(urlOf('run', confirmedHostId), choiceOf(confirmed), 'POST')
      )
    }
  }
}

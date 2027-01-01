'use client'

import { useStreamedQuery } from '@/hooks/use-streamed-query'
import { getBff } from '@/lib/http/bff'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { containerWorkspaceListQueryKey, containerWorkspacesBffPath } from '@/shared/model/machines/container-workspace'
import type { ContainerWorkspaces } from '@/shared/contracts/container-workspaces'
import type { PageRead, Streamed } from '@/shared/model/streamed'

/** Without an answer yet nothing may start, because a container of the account changes what a template does. */
export type OwnWorkspacesRead = Streamed<PageRead<ContainerWorkspaces>>

/** The containers of one account. */
export const useOwnWorkspaces = (source: OwnWorkspacesRead | undefined, userId: string | undefined) => {
  const { data, outdated } = useStreamedQuery(source, {
    queryKey: containerWorkspaceListQueryKey,
    queryFn: ({ signal }) => getBff<ContainerWorkspaces>(containerWorkspacesBffPath, signal),
    // The other pages with this list go on with it, and so does this one.
    keepOnFailure: true,
    ...useLiveQueryOptions(['container-workspaces'], 5_000)
  })
  return { own: data?.workspaces.filter(({ ownerUserId }) => ownerUserId === userId) ?? [], outdated }
}

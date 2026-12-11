'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { searchWorkspaceCandidates } from '@/shared/model/workspace-search'
import type {
  WorkspaceCatalogArea,
  WorkspaceSearchItem,
  WorkspaceSearchResponse
} from '@/shared/contracts/workspace-search'

/** How long a server refinement may answer longer queries locally before the server is asked again. */
const refinementLifetimeMs = 15_000

type Anchor = { context: string; query: string; term: string }

export function useWorkspaceResults(term: string, context: string, exclude?: WorkspaceCatalogArea) {
  // The last term sent to the server. A pending or refinable response for a prefix also answers later letters.
  const [anchor, setAnchor] = useState<Anchor>()
  const query = term.toLowerCase()
  const search = useQuery({
    queryKey: ['workspace-search', anchor?.context, exclude, anchor?.query],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ q: anchor!.term, refine: '1' })
      if (exclude) params.set('exclude', exclude)
      return getBff<WorkspaceSearchResponse>('/api/bff/search?' + params.toString(), signal)
    },
    enabled: Boolean(anchor),
    staleTime: refinementLifetimeMs,
    gcTime: refinementLifetimeMs,
    retry: false,
    refetchOnWindowFocus: false
  })

  const anchored = query && anchor?.context === context && query.startsWith(anchor.query) ? anchor : undefined
  const refinement = search.isStale ? undefined : search.data?.refinement
  let result: { items: WorkspaceSearchItem[]; partial: boolean } | undefined
  if (anchored && query === anchored.query && !search.isPending) {
    result = { items: search.data?.items ?? [], partial: !search.data || search.data.partial }
  } else if (anchored && refinement) {
    result = { items: searchWorkspaceCandidates(refinement, query).items, partial: false }
  }
  const waiting = Boolean(anchored && search.isPending)

  // Adjusts the anchor during render; leaving a query unobserved cancels its request.
  if (!query && anchor) setAnchor(undefined)
  if (query && !result && !waiting) setAnchor({ context, query, term })

  return {
    items: result?.items ?? [],
    pending: Boolean(query && !result),
    partial: Boolean(result?.partial)
  }
}

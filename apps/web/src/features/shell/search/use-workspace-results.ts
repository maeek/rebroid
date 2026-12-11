'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useValueChange } from '@/hooks/use-value-change'
import { getBff } from '@/lib/http/bff'
import { searchWorkspaceCandidates } from '@/shared/model/workspace-search'
import type { WorkspaceCatalogArea, WorkspaceSearchResponse } from '@/shared/contracts/workspace-search'

type Batch = {
  context: string
  term: string
  result?: WorkspaceSearchResponse
}

export function useWorkspaceResults(term: string, context: string, exclude?: WorkspaceCatalogArea) {
  const [batch, setBatch] = useState<Batch>()
  const pending = useRef<{ context: string; term: string; controller: AbortController }>(undefined)
  const query = term.toLowerCase()
  const result = useMemo(() => {
    if (!query || !batch || context !== batch.context) return
    if (query === batch.term) return batch
    if (batch.result?.refinement && query.startsWith(batch.term)) {
      return { result: { ...searchWorkspaceCandidates(batch.result.refinement, query), partial: false } }
    }
  }, [batch, context, query])

  useValueChange([query], () => {
    if (!query) setBatch(undefined)
  })

  useEffect(() => {
    if (result || !query) {
      pending.current?.controller.abort()
      pending.current = undefined
      return
    }
    const current = pending.current
    // A broad in-flight query can also answer the next letters. If it was capped,
    // resolving it re-runs this effect and fetches the latest full query.
    if (current?.context === context && query.startsWith(current.term)) return
    current?.controller.abort()
    const controller = new AbortController()
    pending.current = { controller, term: query, context }
    const params = new URLSearchParams({ q: term, refine: '1' })
    if (exclude) params.set('exclude', exclude)
    void getBff<WorkspaceSearchResponse>('/api/bff/search?' + params.toString(), controller.signal).then(
      data => {
        if (controller.signal.aborted) return
        pending.current = undefined
        setBatch({ context, term: query, result: data })
      },
      () => {
        if (controller.signal.aborted) return
        pending.current = undefined
        setBatch({ context, term: query })
      }
    )
  }, [query, term, context, result, batch, exclude])

  useEffect(
    () => () => {
      pending.current?.controller.abort()
      pending.current = undefined
    },
    []
  )
  useEffect(() => {
    if (!batch?.result?.refinement) return
    const { items, partial } = batch.result
    const expire = () => setBatch(current => (current === batch ? { ...batch, result: { items, partial } } : current))
    const timeout = window.setTimeout(expire, 15_000)
    return () => window.clearTimeout(timeout)
  }, [batch])
  return {
    items: result?.result?.items ?? [],
    pending: Boolean(query && !result),
    partial: Boolean(result && (!result.result || result.result.partial))
  }
}

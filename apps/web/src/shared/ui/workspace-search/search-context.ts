'use client'

import { createContext, useContext, useLayoutEffect, useRef, type ElementType, type RefObject } from 'react'
import type { SearchArtwork, WorkspaceSearchItem } from '@/shared/contracts/workspace-search'

export type LocalSearchItem = {
  key: string
  title: string
  detail: string
  navigation?: 'page' | 'section'
  artwork?: SearchArtwork
  Icon?: ElementType<{ className?: string }>
  area?: WorkspaceSearchItem['area']
  keywords?: string
  href?: string
  open?: () => void
}

export type SearchScope = {
  localByDefault?: boolean
  label: string
  value: string
  apply?: (query: string) => void
  disabled?: boolean
  items?: (query: string) => LocalSearchItem[]
  loadItems?: (query: string, signal: AbortSignal) => Promise<LocalSearchItem[]>
}

export type WorkspaceSearchSession = {
  pathname: string
  scopes: SearchScope[]
  initialScope: number
  opener: HTMLElement | null
  sections: LocalSearchItem[]
}

export const DrawerSearchContext = createContext<{
  snapshot: () => WorkspaceSearchSession
  pages: LocalSearchItem[]
} | null>(null)

type Anchor = RefObject<HTMLElement | null>
export type RegisteredScope = { anchor: Anchor; read: () => SearchScope }
type GridReader = (query: string) => LocalSearchItem[]

export const WorkspaceSearchContext = createContext<{
  register: (scope: RegisteredScope) => () => void
  gridReaders: Map<Anchor, GridReader>
  primary?: RegisteredScope
  host: HTMLElement | null
  open: (anchor?: Anchor) => void
} | null>(null)

export const SearchGridContext = createContext<Anchor | null>(null)

export function useWorkspaceSearchScope(scope: SearchScope) {
  const context = useContext(WorkspaceSearchContext)
  const register = context?.register
  const anchorRef = useRef<HTMLDivElement>(null)
  const latest = useRef(scope)
  useLayoutEffect(() => {
    latest.current = scope
  })
  useLayoutEffect(() => register?.({ anchor: anchorRef, read: () => latest.current }), [register])
  return {
    anchorRef,
    filterHost: context?.primary?.anchor === anchorRef ? context.host : null,
    openSearch: () => context?.open(anchorRef)
  }
}

export function useGridSearchRows(readRows: GridReader) {
  const anchor = useContext(SearchGridContext)
  const readers = useContext(WorkspaceSearchContext)?.gridReaders
  useLayoutEffect(() => {
    if (!readers || !anchor) return
    readers.set(anchor, readRows)
    return () => {
      readers.delete(anchor)
    }
  }, [readers, anchor, readRows])
}

export function rankSearchItems(items: Iterable<LocalSearchItem>, query: string, limit = 8) {
  const term = query.trim().toLocaleLowerCase()
  const rank = (item: LocalSearchItem) => {
    if (!term) return 0
    const title = item.title.toLocaleLowerCase()
    if (title === term) return 0
    if (title.startsWith(term)) return 1
    if (title.includes(term)) return 2
    if ([item.detail, item.keywords].some(value => value?.toLocaleLowerCase().includes(term))) return 3
    return 4
  }
  // Within a rank, input order wins. Only the first N distinct destinations
  // in each rank can appear in the final N, even when ranks share a URL.
  const buckets = Array.from({ length: 4 }, () => new Map<string, LocalSearchItem>())
  for (const item of items) {
    const bucket = buckets[rank(item)]
    if (!bucket || bucket.size >= limit) continue
    const id = item.href ?? item.key
    if (!bucket.has(id)) bucket.set(id, item)
    if (buckets[0].size === limit) break
  }
  const best = new Map<string, LocalSearchItem>()
  for (const bucket of buckets) {
    for (const [id, item] of bucket) {
      if (!best.has(id)) best.set(id, item)
      if (best.size === limit) return Array.from(best.values())
    }
  }
  return Array.from(best.values())
}

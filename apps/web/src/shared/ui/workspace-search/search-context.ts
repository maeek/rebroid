'use client'

import { createContext, useContext, useLayoutEffect, useRef, type ElementType, type RefObject } from 'react'
import { nameRank } from '@/shared/model/workspace-search'
import type { SearchArtwork, WorkspaceSearchItem } from '@/shared/contracts/workspace-search'
import type { Route } from 'next'

/**
 * What a search result or scope is about. It picks the result icon and, for catalog areas, which workspace results
 * a page scope already covers. Its name is shown through `shell.search.categories.<category>`.
 */
export const searchCategories = [
  'devices',
  'virtualMachines',
  'overview',
  'workflows',
  'aiAgent',
  'files',
  'activity',
  'configuration',
  'diagnostics',
  'network',
  'connection',
  'profiles',
  'apkLibrary',
  'schedules',
  'runs',
  'runHistory',
  'containers',
  'containerWorkspaces',
  'remoteDesktops',
  'images',
  'networks',
  'volumes',
  'users',
  'groups'
] as const
export type SearchCategory = (typeof searchCategories)[number]

const areaCategories = {
  Devices: 'devices',
  'Virtual machines': 'virtualMachines',
  'Container workspaces': 'containerWorkspaces',
  'Remote desktops': 'remoteDesktops',
  Workflows: 'workflows',
  'APK library': 'apkLibrary',
  Schedules: 'schedules',
  Runs: 'runs',
  Containers: 'containers',
  Images: 'images',
  Networks: 'networks',
  Volumes: 'volumes'
} as const satisfies Record<WorkspaceSearchItem['area'], SearchCategory>

/** The category of a workspace result's area (an English identifier the server sends). */
export const searchCategoryForArea = (area: WorkspaceSearchItem['area']): SearchCategory => areaCategories[area]

export type LocalSearchItem = {
  key: string
  title: string
  detail: string
  navigation?: 'page' | 'section'
  artwork?: SearchArtwork
  Icon?: ElementType<{ className?: string }>
  area?: WorkspaceSearchItem['area']
  category?: SearchCategory
  keywords?: string
  href?: Route
  open?: () => void
}

export type SearchScope = {
  localByDefault?: boolean
  /** The scope's name, in the active language. */
  label: string
  category?: SearchCategory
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

/** How well an item's name matches; 3 when only something else about it does. */
export const searchNameRank = (item: LocalSearchItem, query: string) => nameRank(item.title, query.trim().toLowerCase())

export function rankSearchItems(items: Iterable<LocalSearchItem>, query: string, limit = 8) {
  const term = query.trim().toLowerCase()
  const rank = (item: LocalSearchItem) => {
    if (!term) return 0
    const byName = nameRank(item.title, term)
    if (byName < 3) return byName
    return [item.detail, item.keywords].some(value => value?.toLowerCase().includes(term)) ? 3 : 4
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

/** Ranks each group by itself, so that none takes the places of another, and then all of them together. */
export const rankSearchGroups = (groups: LocalSearchItem[][], query: string, limit: number) =>
  groups
    .flatMap(items => rankSearchItems(items, query, limit))
    .toSorted((left, right) => searchNameRank(left, query) - searchNameRank(right, query))

export const workspaceCatalogAreas = ['Devices', 'Workflows', 'APK library'] as const
export type WorkspaceCatalogArea = (typeof workspaceCatalogAreas)[number]

export type SearchArtwork =
  { kind: 'device' } | { kind: 'machine'; icon: string | null } | { kind: 'app' | 'apk'; src?: string | null }

export const managedDeviceSearchArtwork = (src?: string | null): SearchArtwork => ({ kind: 'app', src })
/** A virtual machine: its icon, or the one its operating system suggests. */
export const virtualMachineSearchArtwork = (icon: string | null): SearchArtwork => ({ kind: 'machine', icon })
export const externalDeviceSearchArtwork = { kind: 'device' } as const
export const apkSearchArtwork = (id: string): SearchArtwork => ({
  kind: 'apk',
  src: `/api/bff/apks/${encodeURIComponent(id)}/icon`
})

export type WorkspaceSearchItem = {
  title: string
  detail: string
  artwork?: SearchArtwork
  href: string
  area: WorkspaceCatalogArea | 'Schedules' | 'Runs' | 'Containers' | 'Images' | 'Networks' | 'Volumes'
}

export type WorkspaceSearchCandidate = WorkspaceSearchItem & {
  id: string
  fields?: ReadonlyArray<readonly [label: string, value: string | null | undefined]>
}

export type WorkspaceSearchResponse = {
  /** All matches, including those outside the display limit, when small enough to refine locally. */
  refinement?: WorkspaceSearchCandidate[]
  items: WorkspaceSearchItem[]
  partial: boolean
}

export type WorkspacePageSearchQuery = { pathname: string; params: string; q: string }

export const workflowHistoryPath = /^\/automations\/([A-Za-z0-9_-]{1,128})\/traces$/

const searchableLists = new Set([
  '/automations',
  '/automations/triggers',
  '/automations/runs',
  '/runtime/containers',
  '/runtime/images',
  '/runtime/networks',
  '/runtime/volumes'
])

export const hasWorkspacePageSearch = (pathname: string, params: string) =>
  searchableLists.has(pathname) || (workflowHistoryPath.test(pathname) && !new URLSearchParams(params).has('run'))

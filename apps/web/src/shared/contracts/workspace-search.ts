import type { Route } from 'next'

export const workspaceCatalogAreas = [
  'Devices',
  'Virtual machines',
  'Container workspaces',
  'Remote desktops',
  'Workflows',
  'APK library'
] as const
export type WorkspaceCatalogArea = (typeof workspaceCatalogAreas)[number]

export type SearchArtwork =
  | { kind: 'device' }
  | { kind: 'container'; imageId: string; color?: string | null }
  | { kind: 'machine'; icon: string | null; color?: string | null }
  | { kind: 'app' | 'apk'; src?: string | null }

export const managedDeviceSearchArtwork = (src?: string | null): SearchArtwork => ({ kind: 'app', src })
/** A virtual machine: its icon, or the one its operating system suggests. Without a color it takes that of its title. */
export const virtualMachineSearchArtwork = (icon: string | null, color?: string | null): SearchArtwork => ({
  kind: 'machine',
  icon,
  color
})
/** A container workspace: the app or desktop it runs. */
export const containerWorkspaceSearchArtwork = (imageId: string, color?: string | null): SearchArtwork => ({
  kind: 'container',
  imageId,
  color
})
export const externalDeviceSearchArtwork = { kind: 'device' } as const
export const apkSearchArtwork = (id: string): SearchArtwork => ({
  kind: 'apk',
  src: `/api/bff/apks/${encodeURIComponent(id)}/icon`
})

export type WorkspaceSearchItem = {
  title: string
  detail: string
  artwork?: SearchArtwork
  href: Route
  area: WorkspaceCatalogArea | 'Schedules' | 'Runs' | 'Containers' | 'Images' | 'Networks' | 'Volumes'
}

export type WorkspaceSearchCandidate = WorkspaceSearchItem & {
  id: string
  /** Kept in front of the matched field, which otherwise replaces the detail. */
  state?: string
  fields?: ReadonlyArray<readonly [label: string, value: string | null | undefined]>
}

export type WorkspaceSearchResponse = {
  /** All matches, including those outside the display limit, when small enough to refine locally. */
  refinement?: WorkspaceSearchCandidate[]
  items: WorkspaceSearchItem[]
  partial: boolean
}

export type WorkspacePageSearchQuery = { pathname: string; params: string; q: string }

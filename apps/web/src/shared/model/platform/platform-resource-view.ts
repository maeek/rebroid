import type { Route } from 'next'

/** Sections of the Docker image and network pages, besides the overview. */
export const platformResourceSections = ['configuration', 'inspect'] as const

/** A volume has a handful of facts, and they fit on its overview. */
export const volumeResourceSections = ['inspect'] as const

export type PlatformResourceView = 'overview' | (typeof platformResourceSections)[number]

export type VolumeResourceView = 'overview' | (typeof volumeResourceSections)[number]

type ResourcePage =
  | '/admin/docker/images/[hostId]/[id]'
  | '/admin/docker/networks/[hostId]/[id]'
  | '/admin/docker/volumes/[hostId]/[name]'

export const readVolumeResourceView = (view: unknown): VolumeResourceView =>
  view === 'inspect' ? 'inspect' : 'overview'

export const platformResourceViewPage = <Page extends ResourcePage, View extends PlatformResourceView>(
  page: Page,
  view: View
) => (view === 'overview' ? page : `${page}/${view}`) as Page | `${Page}/${Exclude<View, 'overview'>}`

export const platformResourceViewHref = (route: Route, view: PlatformResourceView) =>
  (view === 'overview' ? route : `${route}/${view}`) as Route

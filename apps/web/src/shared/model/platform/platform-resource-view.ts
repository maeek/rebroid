import type { Route } from 'next'

/** Sections of the Docker image, network and volume pages. */
export type PlatformResourceView = 'overview' | 'inspect'

type ResourcePage =
  | '/admin/docker/images/[hostId]/[id]'
  | '/admin/docker/networks/[hostId]/[id]'
  | '/admin/docker/volumes/[hostId]/[name]'

export const readPlatformResourceView = (view: unknown): PlatformResourceView =>
  view === 'inspect' ? 'inspect' : 'overview'

export const platformResourceViewPage = (page: ResourcePage, view: PlatformResourceView) =>
  view === 'overview' ? page : (`${page}/${view}` as const)

export const platformResourceViewHref = (route: Route, view: PlatformResourceView) =>
  (view === 'overview' ? route : `${route}/${view}`) as Route

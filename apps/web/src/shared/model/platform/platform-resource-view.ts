/** Tabs of the Docker image and network pages. */
export type PlatformResourceView = 'overview' | 'inspect'

export const readPlatformResourceView = (view: unknown): PlatformResourceView =>
  view === 'inspect' ? 'inspect' : 'overview'

export const platformResourceViewHref = (path: string, view: PlatformResourceView) =>
  view === 'inspect' ? `${path}?view=inspect` : path

import { pagePath } from '@/shared/navigation/path'

export type ContainerResourceView = 'overview' | 'logs' | 'terminal' | 'inspect'

export const readContainerResourceView = (view: unknown): ContainerResourceView =>
  view === 'logs' || view === 'terminal' || view === 'inspect' ? view : 'overview'

/** The page of each section of a container. */
export const containerResourcePage = (view: ContainerResourceView) =>
  view === 'overview' ? '/admin/docker/containers/[id]' : (`/admin/docker/containers/[id]/${view}` as const)

export const containerResourceHref = (id: string, view: ContainerResourceView = 'overview') =>
  pagePath(containerResourcePage(view), { id })

import { pagePath } from '@/shared/navigation/path'
import type { DockerResourceRef } from '@/shared/contracts/platform'

export type ContainerResourceView = 'overview' | 'logs' | 'terminal' | 'inspect'

export const readContainerResourceView = (view: unknown): ContainerResourceView =>
  view === 'logs' || view === 'terminal' || view === 'inspect' ? view : 'overview'

/** The page of each section of a container. */
export const containerResourcePage = (view: ContainerResourceView) =>
  view === 'overview'
    ? '/admin/docker/containers/[hostId]/[id]'
    : (`/admin/docker/containers/[hostId]/[id]/${view}` as const)

export const containerResourceHref = ({ hostId, id }: DockerResourceRef, view: ContainerResourceView = 'overview') =>
  pagePath(containerResourcePage(view), { hostId, id })

export const networkHref = ({ hostId, id }: DockerResourceRef) =>
  pagePath('/admin/docker/networks/[hostId]/[id]', { hostId, id })

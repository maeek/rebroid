import { pagePath } from '@/shared/navigation/path'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** The sections of a container's page after the overview, as their address names them. */
export const containerResourceSections = [
  'logs',
  'processes',
  'terminal',
  'networks',
  'storage',
  'configuration',
  'inspect'
] as const

export type ContainerResourceView = 'overview' | (typeof containerResourceSections)[number]

export const readContainerResourceView = (view: unknown): ContainerResourceView =>
  containerResourceSections.find(section => section === view) ?? 'overview'

/** The page of each section of a container. */
export const containerResourcePage = (view: ContainerResourceView) =>
  view === 'overview'
    ? '/admin/docker/containers/[hostId]/[id]'
    : (`/admin/docker/containers/[hostId]/[id]/${view}` as const)

export const containerResourceHref = ({ hostId, id }: DockerResourceRef, view: ContainerResourceView = 'overview') =>
  pagePath(containerResourcePage(view), { hostId, id })

/** The form that changes the settings of a container. */
export const containerEditHref = ({ hostId, id }: DockerResourceRef) =>
  pagePath('/admin/docker/containers/[hostId]/[id]/edit', { hostId, id })

export const networkHref = ({ hostId, id }: DockerResourceRef) =>
  pagePath('/admin/docker/networks/[hostId]/[id]', { hostId, id })

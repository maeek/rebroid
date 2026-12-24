import 'server-only'
import { assertPlatformAdmin } from '@/server/auth/authorization'
import { listPlatformContainersGridAction } from '@/server/orchestrator/platform/container-actions'
import { listPlatformImagesGridAction } from '@/server/orchestrator/platform/image-actions'
import { listPlatformNetworksGridAction } from '@/server/orchestrator/platform/network-actions'
import { readPlatformVolumesGrid } from '@/server/orchestrator/platform/volume-reads'
import { containerResourceHref, networkHref } from '@/shared/model/container-resource-href'
import { withHostName } from '@/shared/model/platform/docker-host'
import { platformGridQueryFromSearchParams } from '@/shared/model/platform/platform-grid-search'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { pagePath } from '@/shared/navigation/path'
import { pageResultLimit, type PageSearchSource } from '../source'

export const dockerPagesSource: PageSearchSource = {
  matches: pathname => pathname.startsWith(`${pagePath('/admin/docker')}/`),
  read: async (user, pathname, params) => {
    assertPlatformAdmin(user)
    const query = platformGridQueryFromSearchParams(params)
    if (pathname === pagePath('/admin/docker/containers')) {
      const grid = await listPlatformContainersGridAction(query)
      return grid.items.slice(0, pageResultLimit).map(container => ({
        area: 'Containers',
        title: container.names[0] ?? container.shortId,
        detail: withHostName(grid, container, container.image),
        href: containerResourceHref(container)
      }))
    }
    if (pathname === pagePath('/admin/docker/images')) {
      const grid = await listPlatformImagesGridAction(query)
      return grid.items.slice(0, pageResultLimit).map(image => ({
        area: 'Images',
        title: imageDisplayName(image),
        detail: withHostName(grid, image, image.shortId),
        href: pagePath('/admin/docker/images/[hostId]/[id]', { hostId: image.hostId, id: image.id })
      }))
    }
    if (pathname === pagePath('/admin/docker/volumes')) {
      const grid = await readPlatformVolumesGrid(query)
      return grid.items.slice(0, pageResultLimit).map(volume => ({
        area: 'Volumes',
        title: volume.name,
        detail: withHostName(grid, volume, volume.applicationName ?? volume.driver),
        href: pagePath('/admin/docker/volumes/[hostId]/[name]', { hostId: volume.hostId, name: volume.name })
      }))
    }
    const grid = await listPlatformNetworksGridAction(query)
    return grid.items.slice(0, pageResultLimit).map(network => ({
      area: 'Networks',
      title: network.name,
      detail: withHostName(grid, network, network.driver),
      href: networkHref(network)
    }))
  }
}

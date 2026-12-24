import 'server-only'
import { assertPlatformAdmin } from '@/server/auth/authorization'
import { listPlatformContainersGridAction } from '@/server/orchestrator/platform/container-actions'
import { listPlatformImagesGridAction } from '@/server/orchestrator/platform/image-actions'
import { listPlatformNetworksGridAction } from '@/server/orchestrator/platform/network-actions'
import { readPlatformVolumesGrid } from '@/server/orchestrator/platform/volume-reads'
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
      const { items } = await listPlatformContainersGridAction(query)
      return items.slice(0, pageResultLimit).map(container => ({
        area: 'Containers',
        title: container.names[0] ?? container.shortId,
        detail: container.image,
        href: pagePath('/admin/docker/containers/[id]', { id: container.id })
      }))
    }
    if (pathname === pagePath('/admin/docker/images')) {
      const { items } = await listPlatformImagesGridAction(query)
      return items.slice(0, pageResultLimit).map(image => ({
        area: 'Images',
        title: imageDisplayName(image),
        detail: image.shortId,
        href: pagePath('/admin/docker/images/[id]', { id: image.id })
      }))
    }
    if (pathname === pagePath('/admin/docker/volumes')) {
      const { items } = await readPlatformVolumesGrid(query)
      return items.slice(0, pageResultLimit).map(volume => ({
        area: 'Volumes',
        title: volume.name,
        detail: volume.applicationName ?? volume.driver,
        href: pagePath('/admin/docker/volumes/[name]', { name: volume.name })
      }))
    }
    const { items } = await listPlatformNetworksGridAction(query)
    return items.slice(0, pageResultLimit).map(network => ({
      area: 'Networks',
      title: network.name,
      detail: network.driver,
      href: pagePath('/admin/docker/networks/[id]', { id: network.id })
    }))
  }
}

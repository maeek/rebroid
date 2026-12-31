import 'server-only'
import { assertPlatformAdmin } from '@/server/auth/authorization'
import {
  readPlatformContainers,
  readPlatformImages,
  readPlatformNetworks,
  readPlatformVolumes
} from '@/server/orchestrator/platform/inventory-reads'
import { containerResourceHref, networkHref } from '@/shared/model/container-resource-href'
import { withHostName } from '@/shared/model/platform/docker-host'
import { platformGridQueryFromSearchParams } from '@/shared/model/platform/platform-grid-search'
import {
  platformContainersGridResult,
  platformImagesGridResult,
  platformNetworksGridResult,
  platformVolumesGridResult
} from '@/shared/model/platform/platform-grid-utils'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { pagePath } from '@/shared/navigation/path'
import { pageResultLimit, type PageSearchSource } from '../source'

export const dockerPagesSource: PageSearchSource = {
  matches: pathname => pathname.startsWith(`${pagePath('/admin/docker')}/`),
  read: async (user, pathname, params) => {
    assertPlatformAdmin(user)
    const query = platformGridQueryFromSearchParams(params)
    if (pathname === pagePath('/admin/docker/containers')) {
      const list = await readPlatformContainers()
      return platformContainersGridResult(list.rows, query)
        .items.slice(0, pageResultLimit)
        .map(container => ({
          area: 'Containers',
          title: container.names[0] ?? container.shortId,
          detail: withHostName(list, container, container.image),
          href: containerResourceHref(container)
        }))
    }
    if (pathname === pagePath('/admin/docker/images')) {
      const list = await readPlatformImages()
      return platformImagesGridResult(list.rows, query)
        .items.slice(0, pageResultLimit)
        .map(image => ({
          area: 'Images',
          title: imageDisplayName(image),
          detail: withHostName(list, image, image.shortId),
          href: pagePath('/admin/docker/images/[hostId]/[id]', { hostId: image.hostId, id: image.id })
        }))
    }
    if (pathname === pagePath('/admin/docker/volumes')) {
      const list = await readPlatformVolumes()
      return platformVolumesGridResult(list.rows, query)
        .items.slice(0, pageResultLimit)
        .map(volume => ({
          area: 'Volumes',
          title: volume.name,
          detail: withHostName(list, volume, volume.applicationName ?? volume.driver),
          href: pagePath('/admin/docker/volumes/[hostId]/[name]', { hostId: volume.hostId, name: volume.name })
        }))
    }
    const list = await readPlatformNetworks()
    return platformNetworksGridResult(list.rows, query)
      .items.slice(0, pageResultLimit)
      .map(network => ({
        area: 'Networks',
        title: network.name,
        detail: withHostName(list, network, network.driver),
        href: networkHref(network)
      }))
  }
}

import { pagePath } from '@/shared/navigation/path'
import { buildPlatformGridHref } from './runtime-grid-query-utils'
import type { DockerResourceRef, PlatformImage, PlatformImagesGridQuery } from '@/shared/contracts/platform'

type ImagesGridHrefInput = {
  gridQuery: PlatformImagesGridQuery
  patch: Partial<PlatformImagesGridQuery>
}

export const buildImagesGridHref = ({ gridQuery, patch }: ImagesGridHrefInput) =>
  buildPlatformGridHref({
    basePath: pagePath('/admin/docker/images'),
    gridQuery,
    patch
  })

export const canRemoveSelectedImages = (images: PlatformImage[]) => images.length > 0

export const getImageSecondaryLabel = (image: PlatformImage) =>
  image.repoTags.length > 1 ? image.repoTags.slice(1).join(', ') : (image.repoDigests[0] ?? image.shortId)

/** The image's own page on its host. The id is the image's ID or a tag. */
export const imageHref = ({ hostId, id }: DockerResourceRef) =>
  pagePath('/admin/docker/images/[hostId]/[id]', { hostId, id })

export const imageDeviceHref = (applicationId: string) => pagePath('/machines/android/[slug]', { slug: applicationId })

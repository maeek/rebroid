import { pagePath } from '@/shared/navigation/path'
import { buildPlatformGridHref } from './runtime-grid-query-utils'
import type { PlatformImage, PlatformImagesGridQuery } from '@/shared/contracts/platform'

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

export const imageDeviceHref = (applicationId: string) => pagePath('/machines/android/[slug]', { slug: applicationId })

import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { buildPlatformGridHref } from './runtime-grid-query-utils'
import type { PlatformImage, PlatformImagesGridQuery } from '@/shared/contracts/platform'

type ImagesGridHrefInput = {
  gridQuery: PlatformImagesGridQuery
  patch: Partial<PlatformImagesGridQuery>
}

export const buildImagesGridHref = ({ gridQuery, patch }: ImagesGridHrefInput) =>
  buildPlatformGridHref({
    basePath: '/runtime/images',
    gridQuery,
    patch
  })

export const canRemoveSelectedImages = (images: PlatformImage[]) => images.length > 0

export const getImageSecondaryLabel = (image: PlatformImage) =>
  image.repoTags.length > 1 ? image.repoTags.slice(1).join(', ') : (image.repoDigests[0] ?? image.shortId)

export const formatImageContainerCount = (containers: number) => (containers < 0 ? 'unknown' : String(containers))

export const getImageRemoveDialogLabel = (image: PlatformImage | null) =>
  image ? imageDisplayName(image) : 'the selected image'

export const imageDeviceHref = (applicationId: string) => `/devices/${encodeURIComponent(applicationId)}`

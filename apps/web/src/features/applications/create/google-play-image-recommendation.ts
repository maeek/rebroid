import {
  findPlatformImageByReference,
  resolvePlatformImageRuntimeMetadata
} from '@/shared/model/runtime-image/runtime-image-metadata'
import type { PlatformImage } from '@/shared/contracts/platform'

export const recommendGooglePlayImage = (images: PlatformImage[], selectedReference: string) => {
  const selected = findPlatformImageByReference(images, selectedReference)
  const selectedMetadata = selected ? resolvePlatformImageRuntimeMetadata(selected).metadata : null
  const candidates = images.filter(
    image => image !== selected && resolvePlatformImageRuntimeMetadata(image).metadata.gmsMode === 'gapps'
  )

  candidates.sort((left, right) => {
    const leftRank = recommendationRank(left, selectedMetadata?.androidVersion ?? null)
    const rightRank = recommendationRank(right, selectedMetadata?.androidVersion ?? null)
    if (leftRank !== rightRank) return leftRank - rightRank
    const versions = androidVersionOf(right) - androidVersionOf(left)
    if (versions !== 0) return versions
    return Date.parse(right.createdAt) - Date.parse(left.createdAt)
  })
  return candidates[0] ?? null
}

const recommendationRank = (image: PlatformImage, selectedAndroidVersion: string | null) => {
  const metadata = resolvePlatformImageRuntimeMetadata(image).metadata
  if (
    selectedAndroidVersion &&
    metadata.androidVersion === selectedAndroidVersion &&
    metadata.architecture === 'amd64'
  ) {
    return 0
  }
  return 1
}

/** Zero for an image that does not say it, so that it comes last. */
const androidVersionOf = (image: PlatformImage) =>
  Number.parseInt(resolvePlatformImageRuntimeMetadata(image).metadata.androidVersion ?? '', 10) || 0

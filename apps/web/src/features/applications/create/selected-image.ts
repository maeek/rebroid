import { imageIncludesGooglePlayServices } from '@rebroid/core/android/redroid-runtime'
import {
  findPlatformImageByReference,
  resolvePlatformImageRuntimeMetadata,
  runtimeKindForImageReference
} from '@/shared/model/runtime-image/runtime-image-metadata'
import type { CreateAppReadinessInput } from './create-app-readiness'
import type { UploadedApk } from '@/shared/contracts/application'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { DefaultImagePlayServices } from '@rebroid/core/contracts/android-devices'

/** What is known about the image that a new device starts from. */
export const describeSelectedImage = (
  images: PlatformImage[],
  containerImage: string,
  defaults: { image: string; playServices?: DefaultImagePlayServices | null }
) => {
  const image = findPlatformImageByReference(images, containerImage)
  const runtime = image ? resolvePlatformImageRuntimeMetadata(image) : null
  // Null while nothing says whether the image has Google Play services.
  let includesGooglePlay: boolean | null = null
  if (containerImage === defaults.image) {
    if (defaults.playServices?.image === defaults.image) includesGooglePlay = defaults.playServices.includesGooglePlay
  } else if (image && runtime) {
    includesGooglePlay = imageIncludesGooglePlayServices(
      { ...runtime, source: image.runtimeMetadataSource ?? runtime.source },
      image.labels
    )
  }
  const runtimeKind = runtime?.metadata.runtimeKind ?? runtimeKindForImageReference(images, containerImage)
  return {
    runtimeKind,
    isRedroid: runtimeKind === 'redroid',
    androidVersion: runtime?.metadata.androidVersion ?? null,
    includesGooglePlay
  }
}

/** Whether the selected APK gets the Google Play services it needs from the image, and whether to help with that. */
export const googlePlayFit = (
  apk: UploadedApk | null,
  includesGooglePlay: boolean | null,
  /** The image is still being read. */
  imageUnread: boolean
): { status: CreateAppReadinessInput['googlePlay']; showGuidance: boolean } => {
  const verdict = apk?.googlePlayServices.verdict
  if (verdict !== 'required' && verdict !== 'likely') {
    return { status: 'not-needed', showGuidance: apk !== null && !imageUnread && !includesGooglePlay }
  }
  // A satisfied requirement shows inline on the APK; anything else needs the guidance and its next step.
  if (includesGooglePlay === true) return { status: 'included', showGuidance: false }
  if (includesGooglePlay === false) return { status: 'missing', showGuidance: !imageUnread }
  return { status: imageUnread ? 'not-needed' : 'unconfirmed', showGuidance: !imageUnread }
}

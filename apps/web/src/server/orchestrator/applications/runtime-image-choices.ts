import { imageIncludesGooglePlayServices } from '@rebroid/core/android/redroid-runtime'
import 'server-only'
import { assertPermission } from '@/server/auth/permission-errors'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { androidImageRuntime } from '@/shared/model/runtime-image/runtime-image-metadata'
import { hasPermission } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../current-user'
import { listSelectableRuntimeImagesAction } from '../platform/image-actions'
import { orchestratorAppCatalogClient } from './catalog-client'

/** The images that the account can create a device from, as the console offers them: only administrators get a list. */
export const readRuntimeImageChoices = async () => {
  const { permissions } = await getCurrentUserContext('api')
  assertPermission(permissions, 'applications:create', 'You do not have permission to create applications.')
  const [defaultImage, images] = await Promise.all([
    orchestratorAppCatalogClient.defaultImagePlayServices(),
    listSelectableRuntimeImagesAction()
  ])
  return {
    defaultImage,
    canChooseImage: hasPermission(permissions, 'applications:change-base-image'),
    images: images.flatMap(image => {
      const runtime = androidImageRuntime(image)
      if (!runtime) return []
      return {
        image: imageDisplayName(image),
        androidVersion: runtime.metadata.androidVersion,
        architecture: runtime.metadata.architecture,
        includesGooglePlay: imageIncludesGooglePlayServices(runtime, image.labels)
      }
    })
  }
}

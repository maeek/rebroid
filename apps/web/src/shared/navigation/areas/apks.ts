import { IconPackage } from '@tabler/icons-react'
import { defineArea } from '../area'

/** Hidden while Android is off, when nothing can use an APK. The addresses still open. */
export const apksArea = defineArea({
  feature: 'feature.android',
  access: user => Boolean(user.isPlatformAdmin || user.canBrowseApks || user.canReviewApks),
  pages: {
    '/registry/apks': { title: 'apks', nav: true, Icon: IconPackage },
    '/registry/apks/[id]': { title: 'apk' }
  }
})

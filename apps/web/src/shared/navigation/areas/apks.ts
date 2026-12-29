import { defineArea } from '../area'
import { resourceIcons } from '../resource-icons'

/** Hidden while Android is off, when nothing can use an APK. The addresses still open. */
export const apksArea = defineArea({
  feature: 'feature.android',
  access: user => Boolean(user.isPlatformAdmin || user.canBrowseApks || user.canReviewApks),
  pages: {
    '/registry/apks': { title: 'apks', nav: true, Icon: resourceIcons.apk },
    '/registry/apks/[id]': { title: 'apk' }
  }
})

import { IconPackage, IconTemplate } from '@tabler/icons-react'
import { defineArea } from '../area'
import type { ShellUser } from '@/shared/contracts/shell-user'

/** Hidden while Android is off, when nothing can use an APK. The addresses still open. */
const apks = {
  feature: 'feature.android',
  access: (user: ShellUser) => Boolean(user.isPlatformAdmin || user.canBrowseApks || user.canReviewApks)
} as const

export const registryArea = defineArea({
  pages: {
    '/registry/apks': { title: 'apks', nav: true, Icon: IconPackage, ...apks },
    '/registry/apks/[id]': { title: 'apk', ...apks },
    '/registry/templates': {
      title: 'machineTemplates',
      nav: true,
      Icon: IconTemplate,
      feature: 'feature.virtual-machines',
      access: user => Boolean(user.permittedKinds?.includes('virtual-machine'))
    }
  }
})

import { IconPackage, IconTemplate } from '@tabler/icons-react'
import { defineArea } from '../area'
import type { ShellUser } from '@/shared/contracts/shell-user'

const seesApks = (user: ShellUser) => Boolean(user.isPlatformAdmin || user.canBrowseApks || user.canReviewApks)

export const registryArea = defineArea({
  pages: {
    '/registry/apks': { title: 'apks', nav: true, Icon: IconPackage, access: seesApks },
    '/registry/apks/[id]': { title: 'apk', access: seesApks },
    '/registry/templates': {
      title: 'machineTemplates',
      nav: true,
      Icon: IconTemplate,
      feature: 'feature.virtual-machines',
      access: user => Boolean(user.permittedKinds?.includes('virtual-machine'))
    }
  }
})

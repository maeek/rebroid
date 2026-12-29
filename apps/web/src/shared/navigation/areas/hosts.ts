import { IconServer2 } from '@tabler/icons-react'
import { hostFeatures } from '@/shared/model/features/host-features'
import { defineArea } from '../area'

/** The computers that virtual machines and Docker run on. They belong to neither, so they stand beside both. */
export const hostsArea = defineArea({
  group: 'hosts',
  index: '/admin/hosts',
  Icon: IconServer2,
  access: (user, enabled) => user.isPlatformAdmin && hostFeatures.some(enabled),
  pages: {
    '/admin/hosts': { title: 'hosts', nav: true, Icon: IconServer2 },
    '/admin/hosts/[hostId]': { title: 'host' },
    '/admin/hosts/[hostId]/settings': { title: 'settings' }
  }
})

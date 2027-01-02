import { areHostPagesOn } from '@/shared/model/features/host-features'
import { defineArea } from '../area'
import { resourceIcons } from '../resource-icons'

/** The computers that virtual machines and Docker run on. They belong to neither, so they stand beside both. */
export const hostsArea = defineArea({
  group: 'hosts',
  index: '/admin/hosts',
  Icon: resourceIcons.host,
  access: (user, enabled) => user.isPlatformAdmin && areHostPagesOn(enabled),
  pages: {
    '/admin/hosts': { title: 'hosts', nav: true, Icon: resourceIcons.host },
    '/admin/hosts/[hostId]': { title: 'host' },
    '/admin/hosts/[hostId]/docker': { title: 'docker' },
    '/admin/hosts/[hostId]/settings': { title: 'settings' },
    '/admin/hosts/zones': { title: 'zones', nav: true, Icon: resourceIcons.zone },
    '/admin/hosts/zones/[zoneId]': { title: 'zone' }
  }
})

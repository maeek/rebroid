import { IconDatabaseCog, IconDeviceDesktop, IconServer2, IconTemplate, IconTopologyStar3 } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'

export const virtualMachinesArea = defineArea({
  group: 'virtualMachines',
  Icon: IconDeviceDesktop,
  feature: 'feature.virtual-machines',
  access: forAdministrators,
  pages: {
    '/admin/virtual-machines/hosts': { title: 'hosts', nav: true, Icon: IconServer2 },
    '/admin/virtual-machines/hosts/[hostId]': { title: 'host' },
    '/admin/virtual-machines/hosts/[hostId]/settings': { title: 'settings' },
    '/admin/virtual-machines/machines': { title: 'machines', nav: true, Icon: IconDeviceDesktop },
    '/admin/virtual-machines/networks': { title: 'networks', nav: true, Icon: IconTopologyStar3 },
    '/admin/virtual-machines/networks/[hostId]/[networkUuid]': { title: 'network' },
    '/admin/virtual-machines/networks/[hostId]/[networkUuid]/configuration': { title: 'configuration' },
    '/admin/virtual-machines/networks/[hostId]/[networkUuid]/leases': { title: 'leases' },
    '/admin/virtual-machines/networks/[hostId]/[networkUuid]/machines': { title: 'machines' },
    '/admin/virtual-machines/networks/[hostId]/[networkUuid]/xml': { title: 'xml' },
    '/admin/virtual-machines/storage-pools': {
      title: 'storagePools',
      nav: true,
      Icon: IconDatabaseCog
    },
    '/admin/virtual-machines/storage-pools/[hostId]/[poolUuid]': { title: 'storagePool' },
    '/admin/virtual-machines/storage-pools/[hostId]/[poolUuid]/volumes': { title: 'volumes' },
    '/admin/virtual-machines/templates': { title: 'templates', nav: true, Icon: IconTemplate },
    '/admin/virtual-machines/templates/new': { title: 'newTemplate' },
    '/admin/virtual-machines/templates/[id]': { title: 'template' }
  }
})

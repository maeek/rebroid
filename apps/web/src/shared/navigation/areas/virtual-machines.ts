import { defineArea, forAdministrators } from '../area'
import { resourceIcons } from '../resource-icons'

export const virtualMachinesArea = defineArea({
  group: 'virtualMachines',
  index: '/admin/virtual-machines',
  Icon: resourceIcons.virtualMachine,
  feature: 'feature.virtual-machines',
  access: forAdministrators,
  pages: {
    '/admin/virtual-machines': {
      title: 'virtualMachines',
      nav: true,
      sections: true,
      Icon: resourceIcons.virtualMachine
    },
    '/admin/virtual-machines/machines': { title: 'machines', nav: true, Icon: resourceIcons.virtualMachine },
    '/admin/virtual-machines/networks': { title: 'networks', nav: true, Icon: resourceIcons.virtualMachineNetwork },
    '/admin/virtual-machines/networks/[hostId]/[networkUuid]': { title: 'network' },
    '/admin/virtual-machines/networks/[hostId]/[networkUuid]/configuration': { title: 'configuration' },
    '/admin/virtual-machines/networks/[hostId]/[networkUuid]/leases': { title: 'leases' },
    '/admin/virtual-machines/networks/[hostId]/[networkUuid]/machines': { title: 'machines' },
    '/admin/virtual-machines/networks/[hostId]/[networkUuid]/xml': { title: 'xml' },
    '/admin/virtual-machines/storage-pools': {
      title: 'storagePools',
      nav: true,
      Icon: resourceIcons.storagePool
    },
    '/admin/virtual-machines/storage-pools/[hostId]/[poolUuid]': { title: 'storagePool' },
    '/admin/virtual-machines/storage-pools/[hostId]/[poolUuid]/volumes': { title: 'volumes' },
    '/admin/virtual-machines/templates': { title: 'templates', nav: true, Icon: resourceIcons.machineTemplate },
    '/admin/virtual-machines/templates/new': { title: 'newTemplate' },
    '/admin/virtual-machines/templates/[id]': { title: 'template' }
  }
})

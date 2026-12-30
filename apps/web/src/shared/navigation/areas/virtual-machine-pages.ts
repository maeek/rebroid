import { defineArea, forAdministrators } from '../area'

export const virtualMachinePagesArea = defineArea({
  feature: 'feature.virtual-machines',
  pages: {
    '/machines/new/vm': {
      title: 'virtualMachine',
      access: user => Boolean(user.permittedKinds?.includes('virtual-machine'))
    },
    '/machines/new/vm/custom': { title: 'customMachine', access: forAdministrators },
    '/machines/new/vm/import': { title: 'importMachine', access: forAdministrators },
    '/machines/vm/[hostId]/[uuid]': { title: 'virtualMachine' },
    '/machines/vm/[hostId]/[uuid]/files': { title: 'files' },
    '/machines/vm/[hostId]/[uuid]/hardware': { title: 'hardware' },
    '/machines/vm/[hostId]/[uuid]/health': { title: 'machineHealth' },
    '/machines/vm/[hostId]/[uuid]/snapshots': { title: 'snapshots' },
    '/machines/vm/[hostId]/[uuid]/workflows': { title: 'workflows' },
    '/machines/vm/[hostId]/[uuid]/recovery': { title: 'recovery' },
    '/machines/vm/[hostId]/[uuid]/console': { title: 'console' },
    '/machines/vm/[hostId]/[uuid]/activity': { title: 'activity' },
    '/machines/vm/[hostId]/[uuid]/xml': { title: 'xml' },
    '/viewer/vm/[hostId]/[uuid]': { title: 'virtualMachine' }
  }
})

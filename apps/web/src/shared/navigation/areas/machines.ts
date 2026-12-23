import { IconDevices } from '@tabler/icons-react'
import { enabledKinds } from '@/shared/model/machines/machine-kinds'
import { defineArea } from '../area'

const android = { feature: 'feature.android' } as const
const external = { feature: 'feature.external-devices' } as const
const virtual = { feature: 'feature.virtual-machines' } as const

export const machinesArea = defineArea({
  pages: {
    '/machines': { title: 'machines', nav: true, bottomBar: true, Icon: IconDevices },
    // With one kind to offer, the chooser sends on to it.
    '/machines/new': {
      title: 'newMachine',
      access: (user, enabled) => enabledKinds(user.permittedKinds ?? [], enabled).length > 1
    },
    '/machines/new/android': {
      title: 'androidDevice',
      feature: 'feature.android',
      access: user => Boolean(user.permittedKinds?.includes('android'))
    },
    '/machines/new/vm': {
      title: 'virtualMachine',
      feature: 'feature.virtual-machines',
      access: user => Boolean(user.permittedKinds?.includes('virtual-machine'))
    },
    '/machines/new/vm/custom': {
      title: 'customMachine',
      feature: 'feature.virtual-machines',
      access: user => user.isPlatformAdmin
    },
    '/machines/android/[slug]': { ...android, title: 'androidDevice' },
    '/machines/android/[slug]/ai-agent': { ...android, title: 'aiAgent' },
    '/machines/android/[slug]/workflows': { ...android, title: 'workflows' },
    '/machines/android/[slug]/files': { ...android, title: 'files' },
    '/machines/android/[slug]/activity': { ...android, title: 'activity' },
    '/machines/android/[slug]/diagnostics': { ...android, title: 'diagnostics' },
    '/machines/android/[slug]/configuration': { ...android, title: 'configuration' },
    '/machines/android/[slug]/network': { ...android, title: 'network' },
    '/machines/android/[slug]/profiles': { ...android, title: 'profiles' },
    '/machines/external/[id]': { ...external, title: 'externalDevice' },
    '/machines/external/[id]/connection': { ...external, title: 'connection' },
    '/machines/external/[id]/activity': { ...external, title: 'activity' },
    '/machines/external/[id]/diagnostics': { ...external, title: 'diagnostics' },
    '/machines/external/[id]/workflows': { ...external, title: 'workflows' },
    '/machines/external/[id]/ai-agent': { ...external, title: 'aiAgent' },
    '/machines/vm/[hostId]/[uuid]': { ...virtual, title: 'virtualMachine' },
    '/machines/vm/[hostId]/[uuid]/hardware': { ...virtual, title: 'hardware' },
    '/machines/vm/[hostId]/[uuid]/health': { ...virtual, title: 'machineHealth' },
    '/machines/vm/[hostId]/[uuid]/snapshots': { ...virtual, title: 'snapshots' },
    '/machines/vm/[hostId]/[uuid]/workflows': { ...virtual, title: 'workflows' },
    '/machines/vm/[hostId]/[uuid]/recovery': { ...virtual, title: 'recovery' },
    '/machines/vm/[hostId]/[uuid]/console': { ...virtual, title: 'console' },
    '/machines/vm/[hostId]/[uuid]/activity': { ...virtual, title: 'activity' },
    '/machines/vm/[hostId]/[uuid]/xml': { ...virtual, title: 'xml' },
    '/viewer/devices/[id]': { ...android, title: 'androidDevice' },
    '/viewer/vm/[hostId]/[uuid]': { ...virtual, title: 'virtualMachine' }
  }
})

import { IconDeviceDesktop } from '@tabler/icons-react'
import { pagePath } from '@/shared/navigation/path'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/virtual-machines'

export const virtualMachines: CapabilityPresentation<typeof capability.virtualMachines, 'virtual-machine'> = {
  features: {
    'feature.virtual-machines': {
      name: 'virtualMachines',
      Icon: IconDeviceDesktop,
      order: 90,
      group: 'usage',
      docs: 'deployment#virtual-machine-hosts',
      deployment: ['local-libvirt'],
      backup: {
        holds: ['virtualMachineHosts', 'virtualMachineTemplates', 'virtualMachineNotes', 'virtualMachineDefinitions'],
        keys: ['sshHosts', 'hostAgents', 'savedSignIns'],
        leavesOut: ['virtualMachineDisks']
      }
    }
  },
  setup: { 'virtual-machines': { Icon: IconDeviceDesktop, messages: 'options.virtualMachines' } },
  machineKinds: {
    'virtual-machine': {
      feature: 'feature.virtual-machines',
      order: 20,
      newHref: pagePath('/machines/new/vm'),
      mayAdd: account => virtualMachineAbilities(account.permissions, account.isPlatformAdmin).create
    }
  }
}

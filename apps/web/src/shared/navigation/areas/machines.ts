import { IconDevices } from '@tabler/icons-react'
import { enabledKinds, newMachineDestination } from '@/shared/model/machines/machine-kinds'
import { defineArea } from '../area'

export const machinesArea = defineArea({
  pages: {
    '/machines': { title: 'machines', nav: true, bottomBar: true, Icon: IconDevices },
    // With one thing to offer, the chooser sends on to its form.
    '/machines/new': {
      title: 'newMachine',
      access: (user, enabled) =>
        newMachineDestination(enabledKinds(user.permittedKinds ?? [], enabled)) === '/machines/new'
    }
  }
})

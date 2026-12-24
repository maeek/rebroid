import { IconDevices } from '@tabler/icons-react'
import { enabledKinds } from '@/shared/model/machines/machine-kinds'
import { defineArea } from '../area'

export const machinesArea = defineArea({
  pages: {
    '/machines': { title: 'machines', nav: true, bottomBar: true, Icon: IconDevices },
    // With one kind to offer, the chooser sends on to it.
    '/machines/new': {
      title: 'newMachine',
      access: (user, enabled) => enabledKinds(user.permittedKinds ?? [], enabled).length > 1
    }
  }
})

import { IconTemplate } from '@tabler/icons-react'
import { defineArea } from '../area'

export const machineTemplatesArea = defineArea({
  feature: 'feature.virtual-machines',
  access: user => Boolean(user.permittedKinds?.includes('virtual-machine')),
  pages: {
    '/registry/templates': { title: 'machineTemplates', nav: true, Icon: IconTemplate }
  }
})

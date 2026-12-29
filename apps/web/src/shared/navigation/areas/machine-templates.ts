import { defineArea } from '../area'
import { resourceIcons } from '../resource-icons'

export const machineTemplatesArea = defineArea({
  feature: 'feature.virtual-machines',
  access: user => Boolean(user.permittedKinds?.includes('virtual-machine')),
  pages: {
    '/registry/templates': { title: 'machineTemplates', nav: true, Icon: resourceIcons.machineTemplate }
  }
})

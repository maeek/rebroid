import { IconBrandDocker, IconEraser } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'
import { resourceIcons } from '../resource-icons'

export const dockerArea = defineArea({
  group: 'docker',
  index: '/admin/docker',
  Icon: IconBrandDocker,
  feature: 'feature.docker',
  access: forAdministrators,
  pages: {
    '/admin/docker': {
      title: 'docker',
      nav: true,
      Icon: IconBrandDocker,
      healthId: 'docker'
    },
    '/admin/docker/containers': {
      title: 'containers',
      nav: true,
      Icon: resourceIcons.container,
      searchList: true
    },
    '/admin/docker/containers/[hostId]/[id]': { title: 'container' },
    '/admin/docker/containers/[hostId]/[id]/logs': { title: 'logs' },
    '/admin/docker/containers/[hostId]/[id]/processes': { title: 'processes' },
    '/admin/docker/containers/[hostId]/[id]/terminal': { title: 'terminal' },
    '/admin/docker/containers/[hostId]/[id]/networks': { title: 'networks' },
    '/admin/docker/containers/[hostId]/[id]/storage': { title: 'containerStorage' },
    '/admin/docker/containers/[hostId]/[id]/configuration': { title: 'configuration' },
    '/admin/docker/containers/[hostId]/[id]/inspect': { title: 'inspect' },
    '/admin/docker/containers/[hostId]/[id]/edit': { title: 'editContainer' },
    '/admin/docker/images': { title: 'images', nav: true, Icon: resourceIcons.image, searchList: true },
    '/admin/docker/images/[hostId]/[id]': { title: 'image' },
    '/admin/docker/images/[hostId]/[id]/configuration': { title: 'configuration' },
    '/admin/docker/images/[hostId]/[id]/inspect': { title: 'inspect' },
    '/admin/docker/images/build': { title: 'imageBuilder', feature: 'feature.image-builder' },
    '/admin/docker/images/build/custom': { title: 'customImageBuilder', feature: 'feature.image-builder' },
    '/admin/docker/networks': {
      title: 'networks',
      nav: true,
      Icon: resourceIcons.network,
      searchList: true
    },
    '/admin/docker/networks/[hostId]/[id]': { title: 'network' },
    '/admin/docker/networks/[hostId]/[id]/configuration': { title: 'configuration' },
    '/admin/docker/networks/[hostId]/[id]/inspect': { title: 'inspect' },
    '/admin/docker/volumes': {
      title: 'volumes',
      nav: true,
      Icon: resourceIcons.volume,
      searchList: true
    },
    '/admin/docker/volumes/[hostId]/[name]': { title: 'volume' },
    '/admin/docker/volumes/[hostId]/[name]/inspect': { title: 'inspect' },
    '/admin/docker/clean-up': { title: 'dockerCleanUp', nav: true, Icon: IconEraser }
  }
})

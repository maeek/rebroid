import { IconBox, IconBrandDocker, IconDatabase, IconNetwork, IconStack2 } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'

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
      Icon: IconBox,
      searchList: true
    },
    '/admin/docker/containers/[id]': { title: 'container' },
    '/admin/docker/containers/[id]/logs': { title: 'logs' },
    '/admin/docker/containers/[id]/terminal': { title: 'terminal' },
    '/admin/docker/containers/[id]/inspect': { title: 'inspect' },
    '/admin/docker/images': { title: 'images', nav: true, Icon: IconStack2, searchList: true },
    '/admin/docker/images/[id]': { title: 'image' },
    '/admin/docker/images/[id]/inspect': { title: 'inspect' },
    '/admin/docker/images/build': { title: 'imageBuilder', feature: 'feature.image-builder' },
    '/admin/docker/images/build/custom': { title: 'customImageBuilder', feature: 'feature.image-builder' },
    '/admin/docker/networks': {
      title: 'networks',
      nav: true,
      Icon: IconNetwork,
      searchList: true
    },
    '/admin/docker/networks/[id]': { title: 'network' },
    '/admin/docker/networks/[id]/inspect': { title: 'inspect' },
    '/admin/docker/volumes': {
      title: 'volumes',
      nav: true,
      Icon: IconDatabase,
      searchList: true
    },
    '/admin/docker/volumes/[name]': { title: 'volume' },
    '/admin/docker/volumes/[name]/inspect': { title: 'inspect' }
  }
})

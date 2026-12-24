import { defineArea } from '../area'

export const containerWorkspacesArea = defineArea({
  feature: 'feature.container-workspaces',
  pages: {
    '/machines/new/container': {
      title: 'newContainer',
      access: user => Boolean(user.permittedKinds?.includes('container-workspace'))
    },
    '/machines/containers/[id]': { title: 'container' }
  }
})

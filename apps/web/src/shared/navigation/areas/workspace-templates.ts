import { IconAppWindow, IconPackages } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'

/** What administrators offer container workspaces from. The containers themselves are among the machines. */
export const workspaceTemplatesArea = defineArea({
  group: 'containerWorkspaces',
  Icon: IconAppWindow,
  feature: 'feature.container-workspaces',
  access: forAdministrators,
  pages: {
    '/admin/workspaces': { title: 'workspaces', nav: true, Icon: IconAppWindow },
    '/admin/workspaces/registries': { title: 'imageRegistries', nav: true, Icon: IconPackages },
    '/admin/workspaces/new': { title: 'newWorkspace' },
    '/admin/workspaces/[id]': { title: 'workspace' }
  }
})

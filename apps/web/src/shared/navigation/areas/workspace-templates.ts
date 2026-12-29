import { defineArea, forAdministrators } from '../area'
import { resourceIcons } from '../resource-icons'

/** What administrators offer container workspaces from. The containers themselves are among the machines. */
export const workspaceTemplatesArea = defineArea({
  group: 'containerWorkspaces',
  Icon: resourceIcons.workspace,
  feature: 'feature.container-workspaces',
  access: forAdministrators,
  pages: {
    '/admin/workspaces': { title: 'workspaces', nav: true, Icon: resourceIcons.workspace },
    '/admin/workspaces/registries': { title: 'imageRegistries', nav: true, Icon: resourceIcons.imageRegistry },
    '/admin/workspaces/new': { title: 'newWorkspace' },
    '/admin/workspaces/[id]': { title: 'workspace' }
  }
})

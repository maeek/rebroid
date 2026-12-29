import { defineArea, forAdministrators } from '../area'
import { resourceIcons } from '../resource-icons'

/** What administrators offer container workspaces from. The containers themselves are among the machines. */
export const workspaceTemplatesArea = defineArea({
  group: 'containerWorkspaces',
  index: '/admin/workspaces',
  Icon: resourceIcons.workspace,
  feature: 'feature.container-workspaces',
  access: forAdministrators,
  pages: {
    '/admin/workspaces': { title: 'containerWorkspaces', nav: true, sections: true, Icon: resourceIcons.workspace },
    '/admin/workspaces/templates': { title: 'workspaces', nav: true, Icon: resourceIcons.workspace },
    '/admin/workspaces/registries': { title: 'imageRegistries', nav: true, Icon: resourceIcons.imageRegistry },
    '/admin/workspaces/templates/new': { title: 'newWorkspace' },
    '/admin/workspaces/templates/[id]': { title: 'workspace' }
  }
})

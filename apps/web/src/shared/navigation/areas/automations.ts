import { IconMcp } from '@tabler/icons-react'
import { defineArea } from '../area'
import { resourceIcons } from '../resource-icons'
import type { ShellUser } from '@/shared/contracts/shell-user'

const managesWorkflows = (user: ShellUser) => Boolean(user.canManageWorkflows)
const catalog = { feature: 'feature.workflows', access: managesWorkflows } as const

export const automationsArea = defineArea({
  pages: {
    '/automations/workflows': {
      ...catalog,
      title: 'workflows',
      nav: true,
      bottomBar: true,
      Icon: resourceIcons.workflow,
      searchList: true
    },
    '/automations/workflows/new': { ...catalog, title: 'newWorkflow' },
    '/automations/workflows/[id]': { ...catalog, title: 'workflow' },
    '/automations/workflows/[id]/runs': { title: 'runs', access: managesWorkflows, searchList: true },
    '/automations/workflows/[id]/runs/[run]': { title: 'run', access: managesWorkflows },
    '/automations/schedules': {
      ...catalog,
      title: 'schedules',
      nav: true,
      Icon: resourceIcons.schedule,
      searchList: true
    },
    '/automations/webhooks': { ...catalog, title: 'webhooks', nav: true, Icon: resourceIcons.webhook },
    '/automations/webhooks/[id]': { ...catalog, title: 'webhook' },
    '/automations/runs': {
      ...catalog,
      title: 'runs',
      nav: true,
      Icon: resourceIcons.run,
      searchList: true
    },
    '/automations/runs/active': {
      title: 'activeRuns',
      nav: true,
      navInsteadOf: '/automations/workflows',
      bottomBar: true,
      Icon: resourceIcons.workflow,
      access: user => Boolean(user.canInspectRuns)
    },
    '/automations/mcp': {
      title: 'mcp',
      nav: true,
      Icon: IconMcp,
      // While it is off, the page tells an administrator where to turn it on.
      feature: 'feature.workflows',
      access: (user, enabled) => Boolean(user.canConnectAssistants) && (enabled('feature.mcp') || user.isPlatformAdmin)
    }
  }
})

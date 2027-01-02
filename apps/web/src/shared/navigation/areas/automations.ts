import { IconMcp } from '@tabler/icons-react'
import { defineArea, type FeatureCheck } from '../area'
import { resourceIcons } from '../resource-icons'
import type { ShellUser } from '@/shared/contracts/shell-user'

const managesWorkflows = (user: ShellUser) => Boolean(user.canManageWorkflows)
/** What runs that nobody started by hand can do, which administrators decide. */
const limits = {
  feature: 'feature.workflows',
  access: (user: ShellUser) => user.isPlatformAdmin,
  title: 'limits'
} as const
const catalog = { feature: 'feature.workflows', access: managesWorkflows } as const
/** While the MCP server is off, an administrator turns it on here. */
const assistants = {
  feature: 'feature.workflows',
  access: (user: ShellUser, enabled: FeatureCheck) =>
    Boolean(user.canConnectAssistants) && (enabled('feature.mcp') || user.isPlatformAdmin)
} as const
/** The assistants of all accounts, and the most that any of them can do. */
const assistantAdministration = {
  feature: 'feature.workflows',
  access: (user: ShellUser) => Boolean(user.canConnectAssistants) && user.isPlatformAdmin
} as const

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
    '/automations/schedules/limits': limits,
    '/automations/webhooks': { ...catalog, title: 'webhooks', nav: true, Icon: resourceIcons.webhook },
    '/automations/webhooks/limits': limits,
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
    '/automations/mcp': { ...assistants, title: 'mcp', nav: true, Icon: IconMcp },
    '/automations/mcp/connect': { ...assistants, title: 'connectAssistant' },
    '/automations/mcp/everyone': { ...assistantAdministration, title: 'everyonesAssistants' },
    '/automations/mcp/limits': { ...assistantAdministration, title: 'assistantLimit' },
    '/automations/mcp/[assistantId]': { ...assistants, title: 'assistant' }
  }
})

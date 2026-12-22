import { IconCalendarTime, IconHistory, IconSchema, IconWebhook } from '@tabler/icons-react'
import { defineArea } from '../area'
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
      Icon: IconSchema,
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
      Icon: IconCalendarTime,
      searchList: true
    },
    '/automations/webhooks': { ...catalog, title: 'webhooks', nav: true, Icon: IconWebhook },
    '/automations/webhooks/[id]': { ...catalog, title: 'webhook' },
    '/automations/runs': {
      ...catalog,
      title: 'runs',
      nav: true,
      Icon: IconHistory,
      searchList: true
    },
    '/automations/runs/active': {
      title: 'activeRuns',
      nav: true,
      navInsteadOf: '/automations/workflows',
      bottomBar: true,
      Icon: IconSchema,
      access: user => Boolean(user.canInspectRuns)
    }
  }
})

import 'server-only'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { readWhileOn } from '@/server/orchestrator/features'
import { pagePath } from '@/shared/navigation/path'
import { hasPermission } from '@/shared/permissions/permissions'
import type { WorkspaceSearchSource } from '../source'

export const workflowsSource: WorkspaceSearchSource = {
  area: 'Workflows',
  allowed: user => hasPermission(user.permissions, 'automations:manage'),
  read: async (user, text) => {
    const workflows = await readWhileOn(
      'feature.workflows',
      () => orchestratorAutomationsClient.listOptions(user.ownerUserId),
      []
    )
    return workflows.map(workflow => ({
      area: 'Workflows',
      id: workflow.id,
      title: workflow.name,
      href: pagePath('/automations/workflows/[id]', { id: workflow.id }),
      detail: workflow.description || text.t('workflowDetail'),
      fields: [
        [text.t('fields.description'), workflow.description],
        ...workflow.tags.map(tag => [text.t('fields.tag'), tag.name] as const)
      ]
    }))
  }
}

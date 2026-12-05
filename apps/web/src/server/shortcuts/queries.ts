import 'server-only'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listExternalWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { listShortcuts } from '@/server/persistence/workflow-shortcuts-repository'
import { type ShortcutOptions, type ShortcutScope } from '@/shared/contracts/workflow-shortcut'
import { shortcutUser } from './access'

export async function readShortcuts(scope: ShortcutScope, limit?: number) {
  const user = await shortcutUser()
  if (scope === 'managed' || user.externalAllowed) return listShortcuts(user.ownerUserId, scope, limit)
  return scope === 'external' ? [] : listShortcuts(user.ownerUserId, 'managed', limit)
}

export async function readShortcutOptions(scope: ShortcutScope): Promise<ShortcutOptions> {
  const user = await shortcutUser()
  const [workflows, managed, external] = await Promise.all([
    orchestratorAutomationsClient.listRunnableOptions(user.ownerUserId),
    scope === 'external' ? [] : orchestratorAppCatalogClient.listApplicationGallery(user.ownerUserId),
    scope !== 'managed' && user.externalAllowed ? listExternalWorkflowDevices(user) : []
  ])
  return {
    canBrowseExternal: user.canBrowseExternal,
    workflows,
    targets: [
      ...managed
        .filter(row => row.ownerUserId === user.ownerUserId && row.status !== 'removing' && row.status !== 'removed')
        .map(({ id, name }) => ({ id, name, kind: 'managed' as const })),
      ...external
        .filter(row => row.transport !== 'usb' || user.isPlatformAdmin)
        .map(({ id, name }) => ({ id, name, kind: 'external' as const }))
    ]
  }
}

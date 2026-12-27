import 'server-only'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listExternalWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { readWhileOn } from '@/server/orchestrator/features'
import { listShortcuts } from '@/server/persistence/workflow-shortcuts-repository'
import { workflowConnection } from '@/shared/model/workflows/external-connection'
import { isAndroidWorkflow } from '@/shared/model/workflows/workflow-machine'
import { shortcutUser, personalShortcutUser } from './access'
import { readShortcutMachines } from './machines'
import type { RunnableAutomationOption, WorkflowRunTargets } from '@/shared/contracts/automation'
import type { SavedShortcut, ShortcutDeviceOption, ShortcutScope } from '@/shared/contracts/workflow-shortcut'

type DeviceScope = Exclude<ShortcutScope, 'all'>

const listGalleryRows = (ownerUserId?: string) =>
  readWhileOn('feature.android', () => orchestratorAppCatalogClient.listApplicationGallery(ownerUserId), [])

/** The machines that a new shortcut can open. */
export async function readMachineShortcutOptions(scope: ShortcutScope) {
  const user = await personalShortcutUser()
  return (await readShortcutMachines(user, scope === 'all' ? undefined : new Set([scope]))).options()
}

/**
 * The shortcuts of the account. One to a machine that is gone or no longer allowed is left out, so nothing tells its
 * name. One whose machine cannot be read stays, marked as unavailable.
 */
export async function readShortcuts(scope: ShortcutScope, limit?: number): Promise<SavedShortcut[]> {
  const user = await personalShortcutUser()
  const stored = listShortcuts(user.ownerUserId, scope).filter(
    item => item.kind === 'device' || (user.canRunWorkflows && user.shortcutKinds[item.target.kind])
  )
  const kinds = new Set(stored.flatMap(item => (item.kind === 'device' ? [item.target.kind] : [])))
  if (!kinds.size) return stored.slice(0, limit)
  const machines = await readShortcutMachines(user, kinds)
  return stored
    .flatMap((item): SavedShortcut[] => {
      if (item.kind !== 'device') return [item]
      const machine = machines.find(item.target)
      if (machine) return [{ ...item, targetName: machine.name, picture: machine.picture }]
      return machines.mayExist(item.target) ? [{ ...item, unavailable: true as const }] : []
    })
    .slice(0, limit)
}

export async function readWorkflowShortcuts() {
  const user = await shortcutUser()
  return listShortcuts(user.ownerUserId, 'all').filter(
    shortcut => shortcut.kind !== 'device' && user.shortcutKinds[shortcut.target.kind]
  )
}

/** What a shortcut on the pages of one kind of device can run. */
export async function readShortcutOptions(scope: DeviceScope): Promise<WorkflowRunTargets> {
  const { workflows, targets } = await shortcutOptionsFor(await shortcutUser(), scope)
  return { workflows: workflows.filter(isAndroidWorkflow), targets, missing: {} }
}

/** The workflows of an account and the devices it can run them on. */
export async function shortcutOptionsFor(
  user: Awaited<ReturnType<typeof shortcutUser>>,
  scope: ShortcutScope
): Promise<{ workflows: RunnableAutomationOption[]; targets: ShortcutDeviceOption[] }> {
  const [workflows, managed, external] = await Promise.all([
    orchestratorAutomationsClient.listRunnableOptions(user.ownerUserId),
    scope === 'external' ? [] : listGalleryRows(user.ownerUserId),
    scope !== 'managed' && user.externalAllowed ? listExternalWorkflowDevices(user) : []
  ])
  return {
    workflows,
    targets: [
      ...managed
        .filter(row => row.ownerUserId === user.ownerUserId && row.status !== 'removing' && row.status !== 'removed')
        .map(({ id, name, apkPackageName }) => ({
          id,
          name,
          kind: 'managed' as const,
          description: [apkPackageName, id].filter(Boolean).join(' · ')
        })),
      ...external
        .filter(row => row.transport !== 'usb' || user.isPlatformAdmin)
        .map(device => ({
          id: device.id,
          name: device.name,
          kind: 'external' as const,
          description: [device.transport.toUpperCase(), device.id].join(' · '),
          connection: workflowConnection(device)
        }))
    ]
  }
}

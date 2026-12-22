import 'server-only'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listExternalWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { readWhileOn } from '@/server/orchestrator/features'
import { listShortcuts } from '@/server/persistence/workflow-shortcuts-repository'
import {
  type ShortcutOptions,
  type ShortcutScope,
  type SavedShortcut,
  type ShortcutDeviceOption
} from '@/shared/contracts/workflow-shortcut'
import { shortcutUser, personalShortcutUser, readableExternalDeviceOptions } from './access'

type PersonalUser = Awaited<ReturnType<typeof personalShortcutUser>>

const listGalleryRows = (ownerUserId?: string) =>
  readWhileOn('feature.android', () => orchestratorAppCatalogClient.listApplicationGallery(ownerUserId), [])

export async function listShortcutDeviceOptions(
  user: PersonalUser,
  scope: ShortcutScope
): Promise<ShortcutDeviceOption[]> {
  const [managed, external] = await Promise.all([
    scope === 'external' ? [] : listGalleryRows(user.isPlatformAdmin ? undefined : user.ownerUserId),
    scope !== 'managed' && user.canBrowseExternal
      ? readableExternalDeviceOptions(user.ownerUserId, user.isPlatformAdmin)
      : []
  ])
  return [
    ...managed
      .filter(
        row =>
          (user.isPlatformAdmin || row.ownerUserId === user.ownerUserId) &&
          row.status !== 'removing' &&
          row.status !== 'removed'
      )
      .map(row => ({
        kind: 'managed' as const,
        id: row.id,
        name: row.name,
        description: [row.apkPackageName, row.id].filter(Boolean).join(' · ')
      })),
    ...external
  ]
}

export async function readDeviceShortcutOptions(scope: ShortcutScope) {
  return listShortcutDeviceOptions(await personalShortcutUser(scope !== 'managed'), scope)
}

export async function readShortcuts(scope: ShortcutScope, limit?: number): Promise<SavedShortcut[]> {
  const user = await personalShortcutUser(scope !== 'managed')
  const stored = listShortcuts(user.ownerUserId, scope)
  const visible = stored.filter(item =>
    item.kind === 'device'
      ? item.target.kind !== 'external' || user.canBrowseExternal
      : user.canRunWorkflows && (item.target.kind !== 'external' || user.externalAllowed)
  )
  const devices = visible.filter(item => item.kind === 'device')
  if (!devices.length) return visible.slice(0, limit)
  const managed = devices.some(item => item.target.kind === 'managed')
  const external = devices.some(item => item.target.kind === 'external')
  let requested: ShortcutScope = 'all'
  if (!managed) requested = 'external'
  else if (!external) requested = 'managed'
  const targets = await listShortcutDeviceOptions(user, requested)
  const names = new Map(targets.map(item => [item.kind + ':' + item.id, item.name]))
  return visible
    .flatMap((item): SavedShortcut[] => {
      if (item.kind !== 'device') return [item]
      const targetName = names.get(item.target.kind + ':' + item.target.targetDeviceId)
      return targetName ? [{ ...item, targetName }] : []
    })
    .slice(0, limit)
}

export async function readWorkflowShortcuts() {
  const user = await shortcutUser()
  return listShortcuts(user.ownerUserId, user.externalAllowed ? 'all' : 'managed').filter(
    shortcut => shortcut.kind !== 'device'
  )
}

export const readShortcutOptions = async (scope: ShortcutScope) => shortcutOptionsFor(await shortcutUser(), scope)

/** The workflows of an account and the devices it can run them on. */
export async function shortcutOptionsFor(
  user: Awaited<ReturnType<typeof shortcutUser>>,
  scope: ShortcutScope
): Promise<ShortcutOptions> {
  const [workflows, managed, external] = await Promise.all([
    orchestratorAutomationsClient.listRunnableOptions(user.ownerUserId),
    scope === 'external' ? [] : listGalleryRows(user.ownerUserId),
    scope !== 'managed' && user.externalAllowed ? listExternalWorkflowDevices(user) : []
  ])
  return {
    canBrowseExternal: user.canBrowseExternal,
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
        .map(({ id, name, transport, connection, unattendedConnect }) => ({
          id,
          name,
          kind: 'external' as const,
          description: [transport.toUpperCase(), id, shortcutExternalStatus(connection.state, unattendedConnect)].join(
            ' · '
          )
        }))
    ]
  }
}

const shortcutExternalStatus = (state: string, unattendedConnect: boolean) => {
  if (state === 'ready') return 'Verified connection'
  return unattendedConnect ? 'Workflows connect it' : 'Reconnect and verify before running'
}

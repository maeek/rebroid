import { permissionsFor } from '@rebroid/core/automation/target-capabilities'
import { describe, expect, it } from 'vitest'
import { allAreas, areaOf, featuresOf, permissionRule, rulesOf } from './access-areas'
import { missingNeeds } from './access-levels'
import { containerWorkspaceAbilities } from './container-workspaces'
import { mayUseEgressGateways } from './network'
import { allPermissionIds, hasPermission, type PermissionId, type PermissionMap } from './permissions'
import { remoteDesktopAbilities } from './remote-desktops'
import { resolveRuntimeFileAccess } from './runtime-files'
import { virtualMachineAbilities } from './virtual-machines'

const vm = (permissions: PermissionMap) => virtualMachineAbilities(permissions, false)
const container = (permissions: PermissionMap) => containerWorkspaceAbilities(permissions, false)
const desktop = (permissions: PermissionMap) => remoteDesktopAbilities(permissions, false)

/** What the console and the server ask before they act. */
const checks: Partial<Record<PermissionId, (permissions: PermissionMap) => boolean>> = {
  'applications:manage-files': permissions => resolveRuntimeFileAccess(permissions).canManageFiles,
  'applications:transfer-files': permissions => resolveRuntimeFileAccess(permissions).canTransferFiles,
  'applications:use-egress-gateways': mayUseEgressGateways,
  'automations:manage-network': permissions =>
    ['automations:run' as const, 'automations:manage-network' as const, ...permissionsFor('device', ['network'])].every(
      id => hasPermission(permissions, id)
    ),
  'virtual-machines:view': permissions => vm(permissions).view,
  'virtual-machines:start': permissions => vm(permissions).start,
  'virtual-machines:stop': permissions => vm(permissions).stop,
  'virtual-machines:restart': permissions => vm(permissions).restart,
  'virtual-machines:change-autostart': permissions => vm(permissions).changeAutostart,
  'virtual-machines:edit-details': permissions => vm(permissions).editDetails,
  'virtual-machines:configure-console': permissions => vm(permissions).configureConsole,
  'virtual-machines:view-backend-details': permissions => vm(permissions).viewBackendDetails,
  'virtual-machines:manage-snapshots': permissions => vm(permissions).manageSnapshots,
  'virtual-machines:create': permissions => vm(permissions).create,
  'virtual-machines:delete': permissions => vm(permissions).delete,
  'virtual-machines:open-console': permissions => vm(permissions).openConsole,
  'virtual-machines:control-console': permissions => vm(permissions).console.control,
  'virtual-machines:sync-console-clipboard': permissions => vm(permissions).console.clipboard,
  'container-workspaces:view': permissions => container(permissions).view,
  'container-workspaces:create': permissions => container(permissions).create,
  'container-workspaces:operate': permissions => container(permissions).operate,
  'container-workspaces:open': permissions => container(permissions).open,
  'container-workspaces:control': permissions => container(permissions).control,
  'container-workspaces:change-idle-limit': permissions => container(permissions).changeIdleLimit,
  'remote-desktops:view': permissions => desktop(permissions).view,
  'remote-desktops:create': permissions => desktop(permissions).create,
  'remote-desktops:open': permissions => desktop(permissions).open
}

const subsets = (ids: readonly PermissionId[]): PermissionMap[] =>
  ids.reduce<PermissionMap[]>((all, id) => all.flatMap(set => [set, { ...set, [id]: true }]), [{}])

const withAllNeeds = (id: PermissionId): PermissionId[] => {
  const { needs = [], needsOneOf = [] } = permissionRule(id)
  return [...new Set([id, ...[...needs, ...needsOneOf].flatMap(withAllNeeds)])]
}

describe('access areas', () => {
  it('hold every permission exactly once', () => {
    const ids = allAreas.flatMap(area => rulesOf(area).map(rule => rule.id))
    expect(ids.toSorted()).toEqual(allPermissionIds.toSorted())
  })

  it('know the area and the features of a permission', () => {
    expect(areaOf('devices:use-external')).toBe('android')
    expect(featuresOf('applications:start')).toEqual(['feature.android'])
    expect(featuresOf('devices:use-external')).toEqual(['feature.external-devices'])
    expect(featuresOf('api-tokens:manage')).toEqual([])
  })

  it.each(Object.entries(checks))('ask for the same as the check of %s', (key, check) => {
    const id = key as PermissionId
    for (const permissions of subsets(withAllNeeds(id)))
      expect(check(permissions)).toBe(hasPermission(permissions, id) && missingNeeds(permissions, id).length === 0)
  })
})

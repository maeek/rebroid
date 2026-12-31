import 'server-only'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { machineConnectionAbilities, type MachineConnectionAbilities } from '@/shared/permissions/machine-connections'
import { orchestratorVirtualMachinesClient as client } from './client'
import type { ConnectableMachine } from '@/shared/contracts/virtual-machines'
import type { PermissionMap } from '@/shared/permissions/permissions'

/** What the account may do with the connections of machines, or undefined while remote desktops are off. */
export const loadConnectionAccess = async (account: {
  effectivePermissions: PermissionMap
  isPlatformAdmin: boolean
}): Promise<MachineConnectionAbilities | undefined> => {
  const abilities = machineConnectionAbilities(account.effectivePermissions, account.isPlatformAdmin)
  if (!abilities.use) return undefined
  return isFeatureEffective(await loadFeatureFlags(), 'feature.remote-desktops') ? abilities : undefined
}

/** The account's own machines to which it may link a connection: none while either feature is off. */
export const loadConnectableMachines = async (): Promise<ConnectableMachine[]> => {
  const { permissions, isPlatformAdmin, ownerUserId } = await getCurrentUserContext()
  const access = await loadConnectionAccess({ effectivePermissions: permissions, isPlatformAdmin })
  if (!access?.manage || !isFeatureEffective(await loadFeatureFlags(), 'feature.virtual-machines')) return []
  try {
    const { machines, hosts } = await client.listMachines({
      userId: ownerUserId,
      scope: isPlatformAdmin ? 'all' : 'owner'
    })
    return machines
      .filter(machine => machine.ownerUserId === ownerUserId)
      .map(({ hostId, uuid, name, displayName }) => {
        const host = hosts.find(known => known.hostId === hostId)
        return { hostId, hostName: host?.name ?? hostId, hostKind: host?.kind, uuid, name: displayName ?? name }
      })
  } catch {
    // Only a shortcut. The page it is on works without it.
    return []
  }
}

import 'server-only'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import {
  parseVirtualMachineRecentId,
  virtualMachineHref,
  virtualMachineTileSize
} from '@/shared/model/machines/virtual-machine-links'
import { isVirtualMachineOff, isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { RecentApp } from '@/shared/contracts/recent-app'

const statusLabels = { running: 'Running', stopped: 'Stopped' } as const

type User = Awaited<ReturnType<typeof getCurrentUserContext>>

/**
 * The virtual machines among a user's recent visits, as recent machines. A machine the user can no longer see, a
 * feature that is off and a read that fails all leave the entries out, so a recent list never fails on them.
 */
export const listRecentVirtualMachines = async (
  user: User,
  visits: ReadonlyArray<{ id: string; openedAt: number }>
): Promise<RecentApp[]> => {
  const targets = visits.flatMap(visit => {
    const target = parseVirtualMachineRecentId(visit.id)
    return target ? [{ ...visit, ...target }] : []
  })
  const abilities = virtualMachineAbilities(user.permissions, user.isPlatformAdmin)
  if (targets.length === 0 || !abilities.view) return []
  const flags = await loadFeatureFlags()
  if (!flags || !isFeatureEffective(flags, 'feature.virtual-machines')) return []
  try {
    const { hosts, machines } = await orchestratorVirtualMachinesClient.listMachines({
      userId: user.ownerUserId,
      scope: user.isPlatformAdmin ? 'all' : 'owner'
    })
    return targets.flatMap(({ id, openedAt, hostId, uuid }): RecentApp[] => {
      const machine = machines.find(candidate => candidate.hostId === hostId && candidate.uuid === uuid)
      if (!machine?.ownerUserId) return []
      const host = hosts.find(candidate => candidate.hostId === hostId)
      const running = isVirtualMachineRunning(machine.state)
      // A paused, suspended or crashed machine has no state of the Android set; the client shows its own state.
      let status: 'running' | 'stopped' | null = null
      if (running) status = 'running'
      else if (isVirtualMachineOff(machine.state)) status = 'stopped'
      return [
        {
          id,
          name: virtualMachineName(machine),
          openedAt,
          href: virtualMachineHref(hostId, uuid),
          status: status ?? undefined,
          statusKey: status,
          statusLabel: status === null ? null : statusLabels[status],
          displaySize: virtualMachineTileSize,
          vm: {
            hostId,
            uuid,
            hostName: host?.name ?? hostId,
            icon: machine.icon ?? machine.osIcon,
            color: machine.color,
            state: machine.state,
            stateReason: machine.stateReason,
            stale: host?.stale ?? false,
            canViewScreen: abilities.openConsole && machine.ownerUserId === user.ownerUserId
          },
          machine: { kind: 'vm', target: { machine, host }, abilities }
        }
      ]
    })
  } catch {
    return []
  }
}

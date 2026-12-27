import { getTranslations } from 'next-intl/server'
import 'server-only'
import { readWhileOn } from '@/server/orchestrator/features'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { virtualMachineSearchArtwork } from '@/shared/contracts/workspace-search'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { IncompleteSearchError } from '@/shared/model/workspace-search'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { WorkspaceSearchSource } from '../source'
import type { HostReadStatus, VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type { WorkspaceSearchCandidate } from '@/shared/contracts/workspace-search'

const noMachines: VirtualMachineList = { hosts: [], machines: [] }

/** Whether a host's machines are unknown or only the last known ones. A host without an agent yet has none to miss. */
const isUnread = ({ state, available, stale }: HostReadStatus) =>
  stale || (!available && state !== 'disabled' && state !== 'not-enrolled')

export const virtualMachinesSource: WorkspaceSearchSource = {
  area: 'Virtual machines',
  allowed: user => virtualMachineAbilities(user.permissions, user.isPlatformAdmin).view,
  read: async (user, text) => {
    const { hosts, machines } = await readWhileOn(
      'feature.virtual-machines',
      () =>
        orchestratorVirtualMachinesClient.listMachines({
          userId: user.ownerUserId,
          scope: user.isPlatformAdmin ? 'all' : 'owner'
        }),
      noMachines
    )
    const stateText = await getTranslations('machines.machineState')
    const iconName = await getTranslations('virtualMachines.icon')
    const hostById = new Map(hosts.map(host => [host.hostId, host]))
    const owners = getVisibleOwnerDisplayNames(user, [
      ...new Set(machines.flatMap(({ ownerUserId }) => ownerUserId ?? []))
    ])
    const candidates = machines.map((machine): WorkspaceSearchCandidate => {
      const { hostId, uuid, icon, osIcon, ownerUserId } = machine
      const host = hostById.get(hostId)
      const hostName = host?.name ?? hostId
      const { labelKey, reasonKey, stale } = virtualMachineState(machine, { stale: host?.stale })
      const label = stateText(`state.${labelKey}`)
      const state = [
        reasonKey ? `${label} (${stateText(`reason.${reasonKey}`)})` : label,
        ...(stale ? [stateText('stale')] : [])
      ].join(' · ')
      return {
        area: 'Virtual machines',
        id: uuid,
        artwork: virtualMachineSearchArtwork(icon ?? osIcon, machine.color),
        title: virtualMachineName(machine),
        href: virtualMachineHref(hostId, uuid),
        detail: `${state} · ${hostName}`,
        state,
        fields: [
          [text.t('fields.host'), hostName],
          [text.t('fields.system'), osIcon && iconName(osIcon)],
          [text.t('fields.icon'), icon && iconName(icon)],
          [text.t('fields.libvirtName'), machine.name],
          ...machine.tags.map(tag => [text.t('fields.tag'), tag] as const),
          [text.t('fields.owner'), ownerUserId && owners.get(ownerUserId)],
          [text.t('fields.note'), machine.note]
        ]
      }
    })
    if (hosts.some(isUnread)) throw new IncompleteSearchError(candidates)
    return candidates
  }
}

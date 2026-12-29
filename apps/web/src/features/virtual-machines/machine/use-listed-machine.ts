import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { pollingQueryKey } from '@/hooks/use-polling-query'
import {
  isVirtualMachineInactive,
  isVirtualMachineRunning
} from '@/shared/model/machines/virtual-machine-power-actions'
import { recentAppsQueryName } from '@/shared/model/recent-apps/recent-apps'
import { useShellUser } from '@/shared/model/shell-user-context'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'

/**
 * What the lists that this browser already has say about a machine whose page still loads: whether it runs, and whether
 * the page will start with its screen. A machine that is off has no screen. One that no list knows is taken for off, so
 * its page starts with the heading. The answer stays while the page loads.
 */
export const useListedMachine = (hostId: string | undefined, uuid: string | undefined) => {
  const queryClient = useQueryClient()
  const isAdmin = useShellUser()?.isPlatformAdmin ?? false
  const [listedMachine] = useState(() => {
    const recent = queryClient
      .getQueryData<RecentApp[]>(pollingQueryKey(recentAppsQueryName))
      ?.find(({ vm }) => vm?.hostId === hostId && vm?.uuid === uuid)?.vm
    const listed = queryClient
      .getQueryData<VirtualMachineList>(virtualMachineListQueryKey)
      ?.machines.find(machine => machine.hostId === hostId && machine.uuid === uuid)
    const state = listed?.state ?? recent?.state
    if (!state || isVirtualMachineInactive(state)) return { running: false, screen: false }
    // The sidebar knows whether the machine is the account's own. Only administrators see machines of others.
    return {
      running: isVirtualMachineRunning(state),
      screen: recent ? recent.canViewScreen : !isAdmin || listed?.ownerUserId !== null
    }
  })
  return listedMachine
}

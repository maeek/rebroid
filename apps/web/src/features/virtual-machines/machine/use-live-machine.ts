'use client'

import { useQuery } from '@tanstack/react-query'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import type { VirtualMachineDetailRead, VirtualMachineList } from '@/shared/contracts/virtual-machines'

/**
 * The machine as the live stream last reported it, laid over what the page read on the server. The stream's summary
 * has no hardware, so the server's hardware stays. Before the first snapshot the server's read is what shows.
 */
export const useLiveMachine = (detail: VirtualMachineDetailRead) => {
  const { data: list } = useQuery<VirtualMachineList>({
    queryKey: virtualMachineListQueryKey,
    queryFn: ({ signal }) => readVirtualMachines(signal),
    enabled: false
  })
  const { hostId, uuid } = detail.machine
  const cached = list?.machines.find(machine => machine.hostId === hostId && machine.uuid === uuid)
  const host = list?.hosts.find(candidate => candidate.hostId === hostId) ?? detail.host
  return { machine: { ...detail.machine, ...cached }, host }
}

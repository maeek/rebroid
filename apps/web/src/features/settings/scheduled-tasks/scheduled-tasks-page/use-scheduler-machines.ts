'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'

const schedulerMachinesQueryKey = ['scheduler', 'machines'] as const

/** Every machine the scheduler can act on, read only while a task or the form needs one. */
export const useSchedulerMachines = (enabled: boolean) =>
  useQuery({
    queryKey: schedulerMachinesQueryKey,
    queryFn: ({ signal }) => getBff<VirtualMachineList>('/api/bff/virtual-machines/machines', signal),
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: false
  })

type Listed = Pick<VirtualMachineList, 'hosts' | 'machines'>

/**
 * The machine a task points at. `missing` is true only when the host answered and does not list it, so a host that
 * has not been read yet never shows a machine as gone.
 */
export const findSchedulerMachine = (list: Listed, ref: { hostId: string; uuid: string }) => {
  const uuid = ref.uuid.toLowerCase()
  const machine = list.machines.find(
    candidate => candidate.hostId === ref.hostId && candidate.uuid.toLowerCase() === uuid
  )
  const host = list.hosts.find(candidate => candidate.hostId === ref.hostId)
  return { machine, host, missing: !machine && (host === undefined || host.available) }
}

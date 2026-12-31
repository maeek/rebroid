'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import { storageBusy } from './storage-model'
import type { VirtualMachineStorage } from '@/shared/contracts/virtual-machines'

export const machineStorageQueryKey = (hostId: string, uuid: string) =>
  ['virtual-machines', 'storage', hostId, uuid] as const

/** The machine's disks with their chains and jobs, checkpoints and backup. Read every 2 s while a job runs. */
export const useMachineStorage = (hostId: string, uuid: string) =>
  useQuery({
    queryKey: machineStorageQueryKey(hostId, uuid),
    queryFn: ({ signal }) => getBff<VirtualMachineStorage>(`${virtualMachineRoute(hostId, uuid)}/storage`, signal),
    retry: false,
    refetchInterval: query => (storageBusy(query.state.data) ? 2000 : false)
  })

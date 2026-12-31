'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import type { VirtualMachineSnapshot } from '@/shared/contracts/virtual-machines'

export const machineSnapshotsQueryKey = (hostId: string, uuid: string) =>
  ['virtual-machines', 'snapshots', hostId, uuid] as const

/** The machine's snapshots, newest first. */
export const useMachineSnapshots = (hostId: string, uuid: string, enabled = true) =>
  useQuery({
    queryKey: machineSnapshotsQueryKey(hostId, uuid),
    queryFn: ({ signal }) => getBff<VirtualMachineSnapshot[]>(`${virtualMachineRoute(hostId, uuid)}/snapshots`, signal),
    enabled,
    retry: false
  })

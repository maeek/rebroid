'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import type { VirtualMachineTuning } from '@/shared/contracts/virtual-machines'

export const machineTuningQueryKey = (hostId: string, uuid: string) =>
  ['virtual-machines', 'tuning', hostId, uuid] as const

/** Everything that can be tuned on the machine, as it runs and as it starts next. */
export const useMachineTuning = (hostId: string, uuid: string, enabled: boolean) =>
  useQuery({
    queryKey: machineTuningQueryKey(hostId, uuid),
    queryFn: ({ signal }) => getBff<VirtualMachineTuning>(`${virtualMachineRoute(hostId, uuid)}/tuning`, signal),
    enabled,
    retry: 1,
    refetchOnWindowFocus: false
  })

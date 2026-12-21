'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import type { VirtualMachineCreationOptions } from '@/shared/contracts/virtual-machines'

const creationOptionsQueryKey = (hostId: string) => ['virtual-machines', 'creation-options', hostId] as const

/** What a host offers a new machine: its limits, the system presets, pools with their volumes, and networks. */
export const useCreationOptions = (hostId: string | null) =>
  useQuery({
    queryKey: creationOptionsQueryKey(hostId ?? ''),
    queryFn: ({ signal }) =>
      getBff<VirtualMachineCreationOptions>(
        `/api/bff/virtual-machines/hosts/${encodeURIComponent(hostId ?? '')}/creation-options`,
        signal
      ),
    enabled: hostId !== null,
    retry: false,
    staleTime: 30_000
  })

/** Reads a host's options again, as after adding a pool, network or image from the form. */
export const useRefreshCreationOptions = () => {
  const queryClient = useQueryClient()
  return (hostId: string) => queryClient.invalidateQueries({ queryKey: creationOptionsQueryKey(hostId) })
}

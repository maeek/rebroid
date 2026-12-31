'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import type { VirtualMachineDefinition } from '@/shared/contracts/virtual-machines'

export const machineDefinitionQueryKey = (hostId: string, uuid: string) =>
  ['virtual-machines', 'definition', hostId, uuid] as const

/**
 * A machine's stored definition for the hardware editor. It is read when the editor opens and again on request, never
 * in the background, so the revision a draft is based on stays put until the user reloads or applies.
 */
export const useMachineDefinition = (hostId: string, uuid: string, enabled: boolean) =>
  useQuery({
    queryKey: machineDefinitionQueryKey(hostId, uuid),
    queryFn: ({ signal }) =>
      getBff<VirtualMachineDefinition>(`${virtualMachineRoute(hostId, uuid)}/definition`, signal),
    enabled,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false
  })

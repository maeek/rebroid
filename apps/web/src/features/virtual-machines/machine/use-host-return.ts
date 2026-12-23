'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'

/** Calls `onReturn` once the live stream reports a host as read that was away, or not reported yet, before. */
export const useHostReturn = (hostId: string, onReturn: () => void) => {
  const { data: list } = useQuery<VirtualMachineList>({
    queryKey: virtualMachineListQueryKey,
    queryFn: readVirtualMachines,
    enabled: false
  })
  const host = list?.hosts.find(candidate => candidate.hostId === hostId)
  const isCurrent = host !== undefined && host.available && !host.stale
  const wasCurrent = useRef(isCurrent)
  const returned = useEffectEvent(onReturn)
  useEffect(() => {
    if (isCurrent && !wasCurrent.current) returned()
    wasCurrent.current = isCurrent
  }, [isCurrent])
}

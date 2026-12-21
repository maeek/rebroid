'use client'

import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import type { VirtualMachineConsoleInfo } from '@/shared/contracts/virtual-machines'

/** The machine route's path, which the console info and the console session mint share. */
export const virtualMachineRoute = (hostId: string, uuid: string) =>
  `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}`

export const consoleInfoQueryKey = (hostId: string, uuid: string) =>
  ['virtual-machines', 'console-info', hostId, uuid] as const

/**
 * A machine's console setup. The page's server read starts it, and it reads again whenever the machine's state
 * changes, because a stop or start changes what the console needs. The player and the Console tab share it.
 */
export const useVirtualMachineConsoleInfo = (
  hostId: string,
  uuid: string,
  initial: VirtualMachineConsoleInfo,
  state: string
) => {
  const info = useQuery({
    queryKey: consoleInfoQueryKey(hostId, uuid),
    queryFn: ({ signal }) => getBff<VirtualMachineConsoleInfo>(`${virtualMachineRoute(hostId, uuid)}/console`, signal),
    initialData: initial,
    // A state change reads it again below; otherwise it changes only when an administrator edits the console.
    staleTime: 5 * 60_000
  })
  const refetch = info.refetch
  const lastState = useRef(state)
  useEffect(() => {
    if (lastState.current === state) return
    lastState.current = state
    void refetch()
  }, [state, refetch])
  return { info: info.data, refetch }
}

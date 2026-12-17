'use client'

import { createContext, useContext, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { sendBff } from '@/lib/http/bff'
import {
  applyEventToConsoles,
  applyEventToMachines,
  consoleAutomationQueryKey,
  readVirtualMachines,
  virtualMachinesQueryKey,
  type ConsoleAutomationStates
} from './virtual-machine-cache'
import { startVirtualMachineStream, type VirtualMachineStreamStatus } from './virtual-machine-event-stream'
import type { VirtualMachineEventStream, VirtualMachineList } from '@/shared/contracts/virtual-machines'

const mintEventStream = (signal: AbortSignal) =>
  sendBff<VirtualMachineEventStream>('/api/bff/virtual-machines/events', {}, 'POST', signal)

type VirtualMachineEventsState = { status: VirtualMachineStreamStatus }

const VirtualMachineEventsContext = createContext<VirtualMachineEventsState | null>(null)

/**
 * Keeps the machine list, host read states and console automation states current for the pages below it. A
 * provider inside another one adds no second subscription, so a tab holds one stream.
 */
export const VirtualMachineEventsProvider = ({
  children,
  enabled = true
}: {
  children: ReactNode
  enabled?: boolean
}) => {
  const parent = useContext(VirtualMachineEventsContext)
  const subscribes = enabled && parent === null
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<VirtualMachineStreamStatus>('connecting')

  const patch = useEffectEvent((event: Parameters<typeof applyEventToMachines>[1]) => {
    queryClient.setQueryData<VirtualMachineList | undefined>(virtualMachinesQueryKey, current =>
      applyEventToMachines(current, event)
    )
    queryClient.setQueryData<ConsoleAutomationStates | undefined>(consoleAutomationQueryKey, current =>
      applyEventToConsoles(current, event)
    )
  })

  const refetch = useEffectEvent(() => {
    void queryClient
      .fetchQuery({
        queryKey: virtualMachinesQueryKey,
        queryFn: ({ signal }) => readVirtualMachines(signal),
        staleTime: 0
      })
      .catch(() => undefined)
  })

  useEffect(() => {
    if (!subscribes) return
    return startVirtualMachineStream({
      mint: mintEventStream,
      onEvent: patch,
      onReconnected: refetch,
      onStatus: setStatus
    })
  }, [subscribes])

  const value = useMemo(() => parent ?? { status: subscribes ? status : 'stopped' }, [parent, status, subscribes])
  return <VirtualMachineEventsContext value={value}>{children}</VirtualMachineEventsContext>
}

/** The live stream's state. Before the first snapshot it is `connecting`, so a list can say so instead of looking empty. */
export const useVirtualMachineEvents = (): VirtualMachineEventsState => {
  const state = useContext(VirtualMachineEventsContext)
  if (!state) throw new Error('useVirtualMachineEvents needs a VirtualMachineEventsProvider.')
  return state
}

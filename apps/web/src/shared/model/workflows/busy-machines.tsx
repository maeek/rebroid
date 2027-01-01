'use client'

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { runMachine, workflowMachineKey } from './workflow-machine'
import type { WorkflowMachineRef } from '@/shared/contracts/automation'
import type { BusyMachine } from '@/shared/contracts/busy-machine'

export const busyMachinesQueryKey = ['automations', 'busy-machines'] as const

const noMachines: ReadonlyMap<string, BusyMachine> = new Map()
const BusyMachinesContext = createContext(noMachines)

/** Keeps which machines are in a run for the whole console, read once per tab. */
export const BusyMachinesProvider = ({ children }: { children: ReactNode }) => {
  const { data } = useQuery({
    queryKey: busyMachinesQueryKey,
    queryFn: ({ signal }) => getBff<BusyMachine[]>('/api/bff/automations/busy-machines', signal),
    retry: false,
    ...useLiveQueryOptions(['runs'], 15_000)
  })
  const machines = useMemo(
    () => (data ? new Map(data.map(machine => [workflowMachineKey(runMachine(machine)), machine])) : noMachines),
    [data]
  )
  return <BusyMachinesContext value={machines}>{children}</BusyMachinesContext>
}

/** Those of the given machines that are in a run now. */
export const useBusyMachines = (machines: readonly (WorkflowMachineRef | null | undefined)[]): BusyMachine[] => {
  const busy = useContext(BusyMachinesContext)
  return machines.flatMap(machine => (machine ? busy.get(workflowMachineKey(machine)) : undefined) ?? [])
}

/** The run that holds a machine now, if there is one. */
export const useBusyMachine = (machine: WorkflowMachineRef | null | undefined): BusyMachine | undefined =>
  useBusyMachines([machine])[0]

/** Every machine in a run that the account hears of. */
export const useBusyMachineRefs = (): WorkflowMachineRef[] =>
  [...useContext(BusyMachinesContext).values()].map(machine => runMachine(machine))

/** Whether a machine is in a run, for a handler that decides when it is called. */
export const useIsBusyMachine = () => {
  const busy = useContext(BusyMachinesContext)
  return (machine: WorkflowMachineRef) => busy.has(workflowMachineKey(machine))
}

import { getBff } from '@/lib/http/bff'
import type {
  ConsoleAutomation,
  HostReadStatus,
  VirtualMachineList,
  VirtualMachineStreamEvent
} from '@/shared/contracts/virtual-machines'

/** The machine list and host read states every VM page reads, kept current by the live stream. */
export const virtualMachinesQueryKey = ['virtual-machines', 'machines'] as const

/** Which machines an automation holds the console of, keyed by `consoleAutomationKey`. */
export const consoleAutomationQueryKey = ['virtual-machines', 'console-automation'] as const

export type ConsoleAutomationStates = Readonly<Record<string, ConsoleAutomation>>

export const consoleAutomationKey = (hostId: string, uuid: string) => `${hostId}/${uuid}`

export const readVirtualMachines = (signal?: AbortSignal) =>
  getBff<VirtualMachineList>('/api/bff/virtual-machines/machines', signal)

const upsertHost = (hosts: HostReadStatus[], host: HostReadStatus) =>
  hosts.some(candidate => candidate.hostId === host.hostId)
    ? hosts.map(candidate => (candidate.hostId === host.hostId ? host : candidate))
    : [...hosts, host]

/** The machine list after one stream event. Events other than a snapshot patch what a snapshot set. */
export const applyEventToMachines = (
  current: VirtualMachineList | undefined,
  event: VirtualMachineStreamEvent
): VirtualMachineList | undefined => {
  const { hosts, machines } = current ?? { hosts: [], machines: [] }
  switch (event.kind) {
    case 'snapshot':
      return { hosts: event.hosts ?? [], machines: event.machines ?? [] }
    case 'host':
      return event.host ? { hosts: upsertHost(hosts, event.host), machines } : current
    case 'host-machines': {
      const { host } = event
      if (!host) return current
      return {
        hosts: upsertHost(hosts, host),
        machines: [...machines.filter(machine => machine.hostId !== host.hostId), ...(event.machines ?? [])]
      }
    }
    case 'machine': {
      const { machine } = event
      if (!machine) return current
      const known = machines.some(item => item.hostId === machine.hostId && item.uuid === machine.uuid)
      return {
        hosts,
        machines: known
          ? machines.map(item => (item.hostId === machine.hostId && item.uuid === machine.uuid ? machine : item))
          : [...machines, machine]
      }
    }
    case 'machine-removed':
      return event.hostId === undefined || event.uuid === undefined
        ? current
        : {
            hosts,
            machines: machines.filter(machine => machine.hostId !== event.hostId || machine.uuid !== event.uuid)
          }
    case 'console':
      return current
  }
}

/** The console automation states after one stream event. */
export const applyEventToConsoles = (
  current: ConsoleAutomationStates | undefined,
  event: VirtualMachineStreamEvent
): ConsoleAutomationStates | undefined => {
  if (event.kind === 'snapshot') {
    return Object.fromEntries(
      (event.consoles ?? []).map(({ hostId, uuid, console }) => [consoleAutomationKey(hostId, uuid), console])
    )
  }
  if (event.kind === 'machine-removed' && event.hostId !== undefined && event.uuid !== undefined) {
    const key = consoleAutomationKey(event.hostId, event.uuid)
    return Object.fromEntries(Object.entries(current ?? {}).filter(([name]) => name !== key))
  }
  if (event.kind === 'console' && event.hostId !== undefined && event.uuid !== undefined && event.console) {
    return { ...current, [consoleAutomationKey(event.hostId, event.uuid)]: event.console }
  }
  return current
}

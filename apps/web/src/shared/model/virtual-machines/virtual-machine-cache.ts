import { getBff } from '@/lib/http/bff'
import { virtualMachineListQueryKey } from './query-keys'
import type {
  ConsoleAutomation,
  HostReadStatus,
  VirtualMachineActionResponse,
  VirtualMachineList,
  VirtualMachineStreamEvent,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { QueryClient } from '@tanstack/react-query'

/** Which machines an automation holds the console of, keyed by `consoleAutomationKey`. */
export const consoleAutomationQueryKey = ['virtual-machines', 'console-automation'] as const

export type ConsoleAutomationStates = Readonly<Record<string, ConsoleAutomation>>

export const consoleAutomationKey = (hostId: string, uuid: string) => `${hostId}/${uuid}`

const upsertHost = (hosts: HostReadStatus[], host: HostReadStatus) =>
  hosts.some(candidate => candidate.hostId === host.hostId)
    ? hosts.map(candidate => (candidate.hostId === host.hostId ? host : candidate))
    : [...hosts, host]

/** The machine list after one stream event. Events other than a snapshot patch the list, so without one they do nothing. */
export const applyEventToMachines = (
  current: VirtualMachineList | undefined,
  event: VirtualMachineStreamEvent
): VirtualMachineList | undefined => {
  if (event.kind === 'snapshot') return { hosts: event.hosts ?? [], machines: event.machines ?? [] }
  if (!current) return current
  const { hosts, machines } = current
  switch (event.kind) {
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

type MachineRef = { hostId: string; uuid: string }

/** The number of the last stream event about each object. `everything` counts for all of them. */
type StreamPositions = { last: number; everything: number; objects: Map<string, number> }

const positionsOf = new WeakMap<QueryClient, StreamPositions>()
const positions = (client: QueryClient) => {
  const known = positionsOf.get(client) ?? { last: 0, everything: 0, objects: new Map<string, number>() }
  positionsOf.set(client, known)
  return known
}

const hostObject = (hostId: string) => `host:${hostId}`
const hostMachinesObject = (hostId: string) => `machines:${hostId}`
const machineObject = ({ hostId, uuid }: MachineRef) => `machine:${hostId}/${uuid}`

const objectsOf = ({ kind, host, machine, hostId, uuid }: VirtualMachineStreamEvent): string[] => {
  if (kind === 'host' && host) return [hostObject(host.hostId)]
  if (kind === 'host-machines' && host) return [hostObject(host.hostId), hostMachinesObject(host.hostId)]
  if (kind === 'machine' && machine) return [machineObject(machine)]
  if (kind === 'machine-removed' && hostId !== undefined && uuid !== undefined) return [machineObject({ hostId, uuid })]
  return []
}

/** Patches the cached machine list and console states with one stream event. */
export const applyStreamEvent = (client: QueryClient, event: VirtualMachineStreamEvent) => {
  const known = positions(client)
  known.last += 1
  if (event.kind === 'snapshot') {
    known.everything = known.last
    known.objects.clear()
  }
  for (const object of objectsOf(event)) known.objects.set(object, known.last)
  client.setQueryData<VirtualMachineList | undefined>(virtualMachineListQueryKey, current =>
    applyEventToMachines(current, event)
  )
  client.setQueryData<ConsoleAutomationStates | undefined>(consoleAutomationQueryKey, current =>
    applyEventToConsoles(current, event)
  )
}

/** Where the stream is now. Take it before a request, to tell afterwards what the stream reported meanwhile. */
export const streamPosition = (client: QueryClient) => positions(client).last

/**
 * What the stream reported since a position. The orchestrator puts every change on the stream, those of the caller
 * included, so the stream's last word on an object is never older than an answer that was asked for before it.
 */
const reportedSince = (client: QueryClient, since: number) => {
  const { everything, objects } = positions(client)
  const reported = (...names: string[]) => everything > since || names.some(name => (objects.get(name) ?? 0) > since)
  return {
    host: ({ hostId }: { hostId: string }) => reported(hostObject(hostId)),
    machine: (ref: MachineRef) => reported(hostMachinesObject(ref.hostId), machineObject(ref))
  }
}

const cachedList = (client: QueryClient) => client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)

const findMachine = (list: VirtualMachineList | undefined, { hostId, uuid }: MachineRef) =>
  list?.machines.find(machine => machine.hostId === hostId && machine.uuid === uuid)

/** Reads the machine list. What the stream reported during the read stays as it reported it. */
export const readVirtualMachines = async ({ client, signal }: { client: QueryClient; signal?: AbortSignal }) => {
  const since = streamPosition(client)
  const read = await getBff<VirtualMachineList>('/api/bff/virtual-machines/machines', signal)
  const current = cachedList(client)
  if (!current || streamPosition(client) === since) return read
  const reported = reportedSince(client, since)
  return {
    hosts: [...read.hosts.filter(host => !reported.host(host)), ...current.hosts.filter(reported.host)],
    machines: [
      ...read.machines.filter(machine => !reported.machine(machine)),
      ...current.machines.filter(reported.machine)
    ]
  }
}

/**
 * Changes a cached machine by the answer to a request that was sent at `since`, unless the stream has reported the
 * machine meanwhile. Returns the machine as it is known now.
 */
export const patchMachineSince = (
  client: QueryClient,
  since: number,
  ref: MachineRef,
  patch: (machine: VirtualMachineSummary) => VirtualMachineSummary
) => {
  if (!reportedSince(client, since).machine(ref)) {
    client.setQueryData<VirtualMachineList>(
      virtualMachineListQueryKey,
      list =>
        list && {
          ...list,
          machines: list.machines.map(machine =>
            machine.hostId === ref.hostId && machine.uuid === ref.uuid ? patch(machine) : machine
          )
        }
    )
  }
  return findMachine(cachedList(client), ref)
}

/** Puts what a machine action answered in the list, like `patchMachineSince`. */
export const applyActionResponse = (
  client: QueryClient,
  since: number,
  { host, machine }: VirtualMachineActionResponse
) => {
  if (!reportedSince(client, since).host(host)) {
    client.setQueryData<VirtualMachineList>(
      virtualMachineListQueryKey,
      list => list && { ...list, hosts: list.hosts.map(known => (known.hostId === host.hostId ? host : known)) }
    )
  }
  return patchMachineSince(client, since, machine, () => machine)
}

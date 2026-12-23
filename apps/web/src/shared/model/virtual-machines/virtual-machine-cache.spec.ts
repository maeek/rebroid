import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { virtualMachineListQueryKey } from './query-keys'
import {
  applyActionResponse,
  applyEventToConsoles,
  applyEventToMachines,
  applyStreamEvent,
  consoleAutomationQueryKey,
  readVirtualMachines,
  streamPosition
} from './virtual-machine-cache'
import type {
  HostReadStatus,
  VirtualMachineList,
  VirtualMachineStreamEvent,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const host = (hostId: string, overrides: Partial<HostReadStatus> = {}): HostReadStatus => ({
  hostId,
  name: hostId,
  kind: 'agent',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: null,
  ...overrides
})
const machine = (hostId: string, uuid: string, name = uuid) => ({ hostId, uuid, name }) as VirtualMachineSummary

const list: VirtualMachineList = {
  hosts: [host('a'), host('b')],
  machines: [machine('a', '1'), machine('a', '2'), machine('b', '3')]
}

describe('applyEventToMachines', () => {
  it('replaces everything with a snapshot', () => {
    const next = applyEventToMachines(list, { kind: 'snapshot', hosts: [host('c')], machines: [machine('c', '9')] })
    expect(next).toEqual({ hosts: [host('c')], machines: [machine('c', '9')] })
  })

  it('builds the list from a snapshot when nothing is cached yet', () => {
    expect(applyEventToMachines(undefined, { kind: 'snapshot', hosts: [], machines: [] })).toEqual({
      hosts: [],
      machines: []
    })
  })

  it('leaves an unknown list unknown for one machine or host', () => {
    expect(applyEventToMachines(undefined, { kind: 'machine', machine: machine('a', '1') })).toBeUndefined()
    expect(applyEventToMachines(undefined, { kind: 'host-machines', host: host('a'), machines: [] })).toBeUndefined()
  })

  it('updates one host read state and keeps the machines', () => {
    const next = applyEventToMachines(list, { kind: 'host', host: host('a', { stale: true }) })
    expect(next?.hosts[0]?.stale).toBe(true)
    expect(next?.machines).toBe(list.machines)
  })

  it('adds a host it has not seen', () => {
    expect(applyEventToMachines(list, { kind: 'host', host: host('c') })?.hosts).toHaveLength(3)
  })

  it('replaces one host machines and read state', () => {
    const next = applyEventToMachines(list, {
      kind: 'host-machines',
      host: host('a', { refreshedAt: '2026-12-17T10:00:00Z' }),
      machines: [machine('a', '4')]
    })
    expect(next?.machines.map(item => item.uuid).sort()).toEqual(['3', '4'])
    expect(next?.hosts[0]?.refreshedAt).toBe('2026-12-17T10:00:00Z')
  })

  it('replaces a machine in place and appends a new one', () => {
    const renamed = applyEventToMachines(list, { kind: 'machine', machine: machine('a', '2', 'renamed') })
    expect(renamed?.machines.map(item => item.name)).toEqual(['1', 'renamed', '3'])
    const added = applyEventToMachines(list, { kind: 'machine', machine: machine('b', '7') })
    expect(added?.machines).toHaveLength(4)
  })

  it('removes a machine by host and uuid', () => {
    const next = applyEventToMachines(list, { kind: 'machine-removed', hostId: 'a', uuid: '1' })
    expect(next?.machines.map(item => item.uuid)).toEqual(['2', '3'])
  })

  it('leaves the list alone for console events', () => {
    const console = { automation: 'idle', viewerInput: 'allow' } as const
    expect(applyEventToMachines(list, { kind: 'console', hostId: 'a', uuid: '1', console })).toBe(list)
  })
})

describe('applyEventToConsoles', () => {
  const held = { automation: 'active', viewerInput: 'block' } as const
  const idle = { automation: 'idle', viewerInput: 'allow' } as const

  it('takes the held consoles from a snapshot, and none when it names none', () => {
    expect(
      applyEventToConsoles(
        {},
        { kind: 'snapshot', hosts: [], machines: [], consoles: [{ hostId: 'a', uuid: '1', console: held }] }
      )
    ).toEqual({
      'a/1': held
    })
    expect(applyEventToConsoles({ 'a/1': held }, { kind: 'snapshot', hosts: [], machines: [] })).toEqual({})
  })

  it('sets one console and clears it with the machine', () => {
    const set = applyEventToConsoles({ 'a/1': held }, { kind: 'console', hostId: 'a', uuid: '1', console: idle })
    expect(set).toEqual({ 'a/1': idle })
    expect(applyEventToConsoles(set, { kind: 'machine-removed', hostId: 'a', uuid: '1' })).toEqual({})
  })

  it('ignores events that carry no console state', () => {
    const current = { 'a/1': held }
    expect(applyEventToConsoles(current, { kind: 'host', host: host('a') })).toBe(current)
  })
})

it('changes nothing for a kind of event that a newer orchestrator sends', () => {
  const client = new QueryClient()
  const consoles = { 'a/1': { automation: 'active', viewerInput: 'block' } }
  client.setQueryData(virtualMachineListQueryKey, list)
  client.setQueryData(consoleAutomationQueryKey, consoles)
  applyStreamEvent(client, { kind: 'newer', hostId: 'a' } as unknown as VirtualMachineStreamEvent)
  expect(client.getQueryData(virtualMachineListQueryKey)).toEqual(list)
  expect(client.getQueryData(consoleAutomationQueryKey)).toEqual(consoles)
})

describe('reads and answers that events overtook', () => {
  let client: QueryClient
  const cached = () => client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)
  const names = (read: VirtualMachineList | undefined) => read?.machines.map(({ name }) => name).sort()
  /** Starts a read of the list through the query and returns what answers it. */
  const startRead = () => {
    const answer = Promise.withResolvers<VirtualMachineList>()
    vi.mocked(getBff).mockReturnValueOnce(answer.promise)
    const read = client.fetchQuery({ queryKey: virtualMachineListQueryKey, queryFn: readVirtualMachines })
    return (data: VirtualMachineList) => {
      answer.resolve(data)
      return read
    }
  }

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(virtualMachineListQueryKey, list)
  })

  it('takes a read as it is when nothing was reported meanwhile', async () => {
    applyStreamEvent(client, { kind: 'machine', machine: machine('a', '1', 'before') })
    const read = { hosts: [host('a')], machines: [machine('a', '1', 'read')] }
    await startRead()(read)
    expect(cached()).toEqual(read)
  })

  it('keeps what was reported during a read, and takes the rest from it', async () => {
    const answer = startRead()
    applyStreamEvent(client, { kind: 'machine', machine: machine('a', '1', 'event') })
    applyStreamEvent(client, { kind: 'machine', machine: machine('a', '4', 'new') })
    applyStreamEvent(client, { kind: 'machine-removed', hostId: 'a', uuid: '2' })
    applyStreamEvent(client, { kind: 'host', host: host('a', { stale: true }) })
    await answer({
      hosts: [host('a'), host('b', { stale: true })],
      machines: [machine('a', '1', 'old'), machine('a', '2', 'gone'), machine('b', '3', 'read')]
    })
    expect(names(cached())).toEqual(['event', 'new', 'read'])
    expect(
      cached()
        ?.hosts.map(({ hostId, stale }) => [hostId, stale])
        .sort()
    ).toEqual([
      ['a', true],
      ['b', true]
    ])
  })

  it('counts a new list of a host for each of its machines, and a snapshot for everything', async () => {
    const answerHost = startRead()
    applyStreamEvent(client, { kind: 'host-machines', host: host('a'), machines: [machine('a', '1', 'event')] })
    await answerHost({ hosts: list.hosts, machines: [machine('a', '2', 'gone'), machine('b', '3', 'read')] })
    expect(names(cached())).toEqual(['event', 'read'])

    const answerAll = startRead()
    applyStreamEvent(client, { kind: 'snapshot', hosts: [host('b')], machines: [machine('b', '3', 'snapshot')] })
    await answerAll(list)
    expect(cached()).toEqual({ hosts: [host('b')], machines: [machine('b', '3', 'snapshot')] })
  })

  it('applies an answer only while the stream has said nothing newer of the machine', () => {
    const since = streamPosition(client)
    const answer = { host: host('a'), machine: machine('a', '1', 'answer') }
    applyStreamEvent(client, { kind: 'machine', machine: machine('a', '2', 'other') })
    expect(applyActionResponse(client, since, answer)?.name).toBe('answer')
    applyStreamEvent(client, { kind: 'machine', machine: machine('a', '1', 'event') })
    expect(applyActionResponse(client, since, answer)?.name).toBe('event')
    expect(names(cached())).toEqual(['3', 'event', 'other'])
  })
})

import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { virtualMachineListQueryKey } from './query-keys'
import { applyEventToMachines, applyStreamEvent, readVirtualMachines } from './virtual-machine-cache'
import type { HostReadStatus, VirtualMachineList, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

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
  it('removes a machine by host and uuid', () => {
    const next = applyEventToMachines(list, { kind: 'machine-removed', hostId: 'a', uuid: '1' })
    expect(next?.machines.map(item => item.uuid)).toEqual(['2', '3'])
  })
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
})

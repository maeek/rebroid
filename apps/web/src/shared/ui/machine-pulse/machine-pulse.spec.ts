import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyPulseHistory, freshPulse, mergePulse, pulseHistoryLength } from './machine-pulse-history'
import { hostPulseKey, MachinePulseStore, pulseKey } from './machine-pulse-store'
import type {
  VirtualMachinePulse,
  VirtualMachinePulses,
  VirtualMachinePulsesRequest
} from '@/shared/contracts/virtual-machines'

const hostId = 'asus'
const uuid = '74e4157d-eeb8-4cd8-b67a-d5cae0179a0b'

const pulse = (overrides: Partial<VirtualMachinePulse> = {}): VirtualMachinePulse => ({
  at: 5_000,
  cpu: 0.5,
  memory: 0.25,
  memoryUsedBytes: 1024,
  memoryTotalBytes: 4096,
  ...overrides
})

const memoryStorage = () => {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value)
  } as unknown as Storage
}

describe('mergePulse', () => {
  it('takes the stored points, then adds only newer ones', () => {
    const seeded = mergePulse(
      emptyPulseHistory,
      pulse({ history: { at: [0, 5_000], cpu: [0.1, 0.5], memory: [null, 0.25] } })
    )
    expect(seeded.points).toEqual([
      { at: 0, cpu: 0.1, memory: null },
      { at: 5_000, cpu: 0.5, memory: 0.25 }
    ])
    expect(mergePulse(seeded, pulse())).toBe(seeded)
    expect(mergePulse(seeded, pulse({ at: 10_000, cpu: 0.7 })).points.at(-1)).toEqual({
      at: 10_000,
      cpu: 0.7,
      memory: 0.25
    })
  })

  it('keeps a fixed number of points and clears a stopped machine', () => {
    let history = emptyPulseHistory
    for (let index = 1; index <= pulseHistoryLength + 5; index += 1)
      history = mergePulse(history, pulse({ at: index * 5_000 }))
    expect(history.points).toHaveLength(pulseHistoryLength)
    expect(mergePulse(history, pulse({ at: null, cpu: null }))).toBe(emptyPulseHistory)
  })

  it('drops points older than two minutes', () => {
    const history = mergePulse(emptyPulseHistory, pulse({ history: { at: [0, 200_000], cpu: [0, 1], memory: [0, 1] } }))
    expect(freshPulse(history, 210_000).points.map(point => point.at)).toEqual([200_000])
  })
})

describe('MachinePulseStore', () => {
  beforeEach(() => vi.useFakeTimers({ now: 100_000 }))
  afterEach(() => vi.useRealTimers())

  const respond = (body: Partial<VirtualMachinePulses> = {}): VirtualMachinePulses => ({
    machines: [],
    hosts: [],
    ...body
  })

  it('reads every visible machine and host in one request, asking for history once', async () => {
    const fetch = vi.fn(async (_body: VirtualMachinePulsesRequest) =>
      respond({
        machines: [{ hostId, uuid, ...pulse({ at: 100_000, history: { at: [100_000], cpu: [0.5], memory: [0.25] } }) }],
        hosts: [{ hostId, ...pulse({ at: 100_000 }) }]
      })
    )
    const store = new MachinePulseStore(fetch, () => false, memoryStorage)
    const stopMachine = store.watch(pulseKey(hostId, uuid))
    const stopHost = store.watch(hostPulseKey(hostId))
    await vi.advanceTimersByTimeAsync(200)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0]?.[0]).toEqual({
      machines: [{ hostId, uuid, history: true }],
      hosts: [{ hostId, history: true }]
    })
    expect(store.get(pulseKey(hostId, uuid)).points).toHaveLength(1)
    expect(store.get(hostPulseKey(hostId)).points).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(5_000)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1]?.[0]).toEqual({
      machines: [{ hostId, uuid, history: undefined }],
      hosts: [{ hostId, history: undefined }]
    })
    stopMachine()
    stopHost()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('reads nothing while the tab is hidden', async () => {
    const fetch = vi.fn(async () => respond())
    const store = new MachinePulseStore(fetch, () => true, memoryStorage)
    store.watch(pulseKey(hostId, uuid))
    await vi.advanceTimersByTimeAsync(20_000)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('restores what was drawn from session storage', async () => {
    const storage = memoryStorage()
    const fetch = vi.fn(async () =>
      respond({
        machines: [{ hostId, uuid, ...pulse({ at: 100_000, history: { at: [100_000], cpu: [0.4], memory: [0.2] } }) }]
      })
    )
    const first = new MachinePulseStore(
      fetch,
      () => false,
      () => storage
    )
    first.watch(pulseKey(hostId, uuid))
    await vi.advanceTimersByTimeAsync(200)
    first.save()

    const second = new MachinePulseStore(
      vi.fn(async () => respond()),
      () => false,
      () => storage
    )
    expect(second.get(pulseKey(hostId, uuid)).points).toEqual([{ at: 100_000, cpu: 0.4, memory: 0.2 }])
  })
})

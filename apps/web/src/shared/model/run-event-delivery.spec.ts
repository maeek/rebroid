import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { replayTerminalRunEvents, subscribeToRunEvents } from './run-event-delivery'
import type { AutomationRunEvent } from '@/shared/contracts/automation'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const runId = 'run-1'
const event = (sequence: number, type: AutomationRunEvent['type']): AutomationRunEvent => ({
  id: `event-${sequence}`,
  runId,
  ownerUserId: 'owner',
  sequence,
  type,
  stepId: null,
  parentStepId: null,
  message: type,
  data: {},
  createdAt: '2026-01-01T00:00:00.000Z'
})

const page = (events: AutomationRunEvent[], nextAfter: number | null = null) => ({ events, nextAfter })
const cursors = () =>
  vi.mocked(getBff).mock.calls.map(([url]) => Number(new URL(url, 'http://web').searchParams.get('after')))
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** A run whose history grows, served the way the BFF does. */
const recordedRun = () => {
  const history: AutomationRunEvent[] = []
  vi.mocked(getBff).mockImplementation(url => {
    const after = Number(new URL(url, 'http://web').searchParams.get('after'))
    return Promise.resolve(page(history.filter(({ sequence }) => sequence > after)))
  })
  return { add: (type: AutomationRunEvent['type']) => history.push(event(history.length + 1, type)), history }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(getBff).mockReset()
})
afterEach(() => vi.useRealTimers())

it('delivers every event once and in order when notifications merge, and ends after the last', async () => {
  const run = recordedRun()
  run.add('run.started')
  const batches: number[][] = []
  const { read } = subscribeToRunEvents({
    runId,
    onEvents: events => batches.push(events.map(({ sequence }) => sequence))
  })
  await wait(0)
  expect(batches).toEqual([[1]])

  for (let step = 0; step < 5; step += 1) {
    run.add('step.progress')
    read()
  }
  await wait(500)
  expect(batches).toEqual([[1], [2, 3, 4, 5, 6]])
  expect(cursors()).toEqual([0, 1])

  await wait(500)
  run.add('step.completed')
  run.add('run.completed')
  read()
  await wait(0)
  expect(batches.at(-1)).toEqual([7, 8])

  read()
  await wait(60_000)
  expect(cursors()).toEqual([0, 1, 6])
})

it('reads once more for an event that was announced during a read', async () => {
  const slow = Promise.withResolvers<ReturnType<typeof page>>()
  vi.mocked(getBff)
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(page([event(1, 'run.completed')]))
  const onEvents = vi.fn()
  const { read } = subscribeToRunEvents({ runId, onEvents })
  await wait(1_000)
  read()
  expect(getBff).toHaveBeenCalledTimes(1)
  slow.resolve(page([]))
  await wait(0)
  expect(onEvents.mock.calls).toEqual([[[event(1, 'run.completed')]]])
})

it('tries a failed read again from the last delivered event', async () => {
  const run = recordedRun()
  run.add('run.started')
  const received: number[] = []
  const onError = vi.fn()
  const onReady = vi.fn()
  const { read, close } = subscribeToRunEvents({
    runId,
    onError,
    onReady,
    onEvents: events => received.push(...events.map(({ sequence }) => sequence))
  })
  await wait(500)
  run.add('step.progress')
  vi.mocked(getBff).mockRejectedValueOnce(new Error('temporarily unavailable'))
  read()
  await wait(1_499)
  expect(onError).toHaveBeenCalledTimes(1)
  expect(onReady).toHaveBeenCalledTimes(1)
  await wait(1)
  expect(cursors()).toEqual([0, 1, 1])
  expect(received).toEqual([1, 2])
  expect(onReady).toHaveBeenCalledTimes(2)
  close()
})

it('stops when the run may no longer be read', async () => {
  vi.mocked(getBff).mockRejectedValue(
    new ActionResultError({ code: 'not_found', message: 'Gone', requestId: 'r', status: 404 })
  )
  const onError = vi.fn()
  const { read } = subscribeToRunEvents({ runId, onError, onEvents: vi.fn() })
  await wait(0)
  read()
  await wait(60_000)
  expect(onError).toHaveBeenCalledTimes(1)
  expect(getBff).toHaveBeenCalledTimes(1)
})

it('still reads the last events when the status says first that the run ended', async () => {
  const overtaken = Promise.withResolvers<ReturnType<typeof page>>()
  vi.mocked(getBff)
    .mockReturnValueOnce(overtaken.promise)
    .mockRejectedValueOnce(new Error('temporarily unavailable'))
    .mockResolvedValueOnce(page([event(1, 'step.completed'), event(2, 'run.completed')]))
  let live = true
  const onEvents = vi.fn()
  subscribeToRunEvents({ runId, isLive: () => live, onEvents })
  live = false
  overtaken.resolve(page([]))
  await wait(3_000)
  expect(onEvents.mock.calls).toEqual([[[event(1, 'step.completed'), event(2, 'run.completed')]]])
  await wait(60_000)
  expect(getBff).toHaveBeenCalledTimes(3)
})

it('follows short history pages through the terminal event', async () => {
  const progress = event(7, 'step.progress')
  const finished = event(8, 'run.completed')
  vi.mocked(getBff)
    .mockResolvedValueOnce({ events: [progress], nextAfter: progress.sequence })
    .mockResolvedValueOnce({ events: [finished], nextAfter: null })
  const onEvents = vi.fn()

  await replayTerminalRunEvents({ runId, after: 6, onEvents, isCurrent: () => true })

  expect(onEvents.mock.calls).toEqual([[[progress]], [[finished]]])
  expect(getBff).toHaveBeenLastCalledWith(`/api/bff/automations/runs/${runId}/events?after=7`, undefined)
})

it('aborts a pending read and delivers nothing once it is closed', async () => {
  const reply = Promise.withResolvers<ReturnType<typeof page>>()
  vi.mocked(getBff).mockReturnValueOnce(reply.promise)
  const onEvents = vi.fn()
  const { read, close } = subscribeToRunEvents({ runId, onEvents })
  const signal = vi.mocked(getBff).mock.lastCall?.[1]
  read()
  close()
  expect(signal?.aborted).toBe(true)
  reply.resolve(page([event(1, 'run.started')]))
  await wait(60_000)
  expect(onEvents).not.toHaveBeenCalled()
  expect(getBff).toHaveBeenCalledTimes(1)
})

it('reconstructs the accepted suffix for every page partition and starting cursor of a six-event history', async () => {
  const history = Array.from({ length: 6 }, (_, index) =>
    event(index + 1, index === 5 ? 'run.completed' : 'step.progress')
  )
  for (let after = 0; after <= history.length; after++) {
    const suffix = history.slice(after)
    const partitions = 2 ** Math.max(0, suffix.length - 1)
    for (let mask = 0; mask < partitions; mask++) {
      const received: AutomationRunEvent[] = []
      const ready = Promise.withResolvers<void>()
      const pageCursors = [after]
      for (let i = 1; i < suffix.length; i++) {
        if (mask & (1 << (i - 1))) pageCursors.push(after + i)
      }
      for (const [index, cursor] of pageCursors.entries()) {
        const nextAfter = pageCursors[index + 1] ?? null
        vi.mocked(getBff).mockResolvedValueOnce({
          events: history.slice(cursor, nextAfter ?? history.length),
          nextAfter
        })
      }
      const readsBefore = vi.mocked(getBff).mock.calls.length
      const { close } = subscribeToRunEvents({
        runId,
        after,
        isLive: () => false,
        onEvents: events => received.push(...events),
        onReady: ready.resolve
      })
      try {
        await ready.promise
        expect(received).toEqual(suffix)
        const urls = vi
          .mocked(getBff)
          .mock.calls.slice(readsBefore)
          .map(([url]) => url)
        expect(urls).toEqual(pageCursors.map(cursor => `/api/bff/automations/runs/${runId}/events?after=${cursor}`))
      } finally {
        close()
      }
    }
  }
})

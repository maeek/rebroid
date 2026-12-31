import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { previewRunEvent } from '@/shared/testing/automation-preview'
import { replayTerminalRunEvents, subscribeToRunEvents } from './run-event-delivery'
import type { AutomationRunEvent } from '@/shared/contracts/automation'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const runId = 'run-1'
const event = (sequence: number, type: AutomationRunEvent['type']): AutomationRunEvent =>
  previewRunEvent({ id: `event-${sequence}`, runId, ownerUserId: 'owner', sequence, type, message: type })

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(getBff).mockReset()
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

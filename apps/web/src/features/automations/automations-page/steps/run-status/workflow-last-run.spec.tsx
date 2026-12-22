import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { WorkflowLastRunProvider } from './workflow-last-run'
import type { WorkflowLastRun } from '../../editor/types'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(() => new Promise(() => {})) }))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn(() => false) }))

const run = (status: WorkflowLastRun['status']): WorkflowLastRun => ({
  id: 'run-1',
  trigger: 'manual',
  status,
  targetDeviceId: 'device-1',
  automationTriggerId: null,
  createdAt: '2026-12-10T10:00:00.000Z',
  stepResults: []
})

function Draft() {
  const [text, setText] = useState('')
  return (
    <input
      aria-label='Draft'
      value={text}
      onChange={event => setText(event.target.value)}
    />
  )
}

it('keeps the step list mounted when a run starts or finishes', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = (initial: WorkflowLastRun | null) => (
    <QueryClientProvider client={client}>
      <WorkflowLastRunProvider
        workflowId='workflow-1'
        initial={initial}
      >
        <Draft />
      </WorkflowLastRunProvider>
    </QueryClientProvider>
  )
  const { rerender } = render(view(run('success')))
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'unsaved edit' } })

  rerender(view(run('running')))
  expect(screen.getByLabelText('Draft')).toHaveValue('unsaved edit')
  rerender(view(null))
  expect(screen.getByLabelText('Draft')).toHaveValue('unsaved edit')
})

it.each([
  ['with each of its events and once a minute while live', true, 60_000],
  ['every two seconds without a stream', false, 2_000]
])('follows the run %s, until it ends', async (_, live, interval) => {
  vi.useFakeTimers()
  try {
    vi.mocked(useStreamLive).mockReturnValue(live)
    vi.mocked(getBff).mockReset().mockResolvedValue(run('running'))
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <WorkflowLastRunProvider
          workflowId='workflow-1'
          initial={run('running')}
        >
          <Draft />
        </WorkflowLastRunProvider>
      </QueryClientProvider>
    )
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    await wait(0)
    expect(client.getQueryCache().getAll()[0].meta).toEqual({ topics: ['run:run-1'] })
    expect(getBff).toHaveBeenCalledTimes(1)
    vi.mocked(getBff).mockResolvedValue(run('success'))
    await wait(interval)
    expect(getBff).toHaveBeenCalledTimes(2)
    await wait(interval * 3)
    expect(getBff).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { renderWithLocale } from '@/test/i18n'
import { AutomationRunEventsPanel } from './automation-run-live-events'
import { AutomationRunStatusBadge } from './automation-run-status-badge'
import { useAutomationRunEvents } from './use-automation-run-events'
import type { AutomationRun, AutomationRunEvent } from '@/shared/contracts/automation'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/shared/model/live/live-events-provider', () => ({
  useStreamLive: vi.fn(() => false),
  useTopicChange: vi.fn()
}))

const run: AutomationRun = {
  id: 'run_1234567890',
  automationId: 'automation_1',
  automationTriggerId: null,
  ownerUserId: 'user_1',
  targetDeviceId: 'app_1',
  targetKind: 'managed',
  targetProfileMode: 'temporary',
  targetProfileName: null,
  trigger: 'manual',
  status: 'queued',
  startedAt: null,
  completedAt: null,
  stepResults: [],
  error: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
}

const failedEvent: AutomationRunEvent = {
  id: 'event_1',
  runId: run.id,
  ownerUserId: 'user_1',
  sequence: 1,
  type: 'run.failed',
  stepId: null,
  parentStepId: null,
  message: 'Provider returned an invalid decision.',
  data: {},
  createdAt: '2026-01-01T00:00:01.000Z'
}

const RunEvents = ({
  run: workflowRun,
  ...props
}: Omit<Parameters<typeof AutomationRunEventsPanel>[0], 'feed' | 'run'> & { run: AutomationRun }) => {
  const feed = useAutomationRunEvents(workflowRun)
  return (
    <>
      <AutomationRunStatusBadge
        runId={workflowRun.id}
        status={feed.status}
      />
      <AutomationRunEventsPanel
        run={workflowRun}
        feed={feed}
        {...props}
      />
    </>
  )
}

describe('AutomationRunEventsPanel', () => {
  it('resumes the same event history at its cursor and starts a different run at zero', async () => {
    const first = { ...failedEvent, type: 'step.completed' as const }
    const next = { ...failedEvent, id: 'event-2', sequence: 2 }
    const other = { ...failedEvent, runId: 'another-run' }
    vi.mocked(getBff)
      .mockResolvedValueOnce({ events: [first], nextAfter: null })
      .mockResolvedValueOnce({ events: [next], nextAfter: null })
      .mockResolvedValueOnce({ events: [other], nextAfter: null })
    const { result, rerender } = renderHook(
      ({ id, enabled }) => useAutomationRunEvents({ id, status: 'success' }, enabled),
      { initialProps: { id: run.id, enabled: true } }
    )
    await waitFor(() => expect(result.current.events).toEqual([first]))
    rerender({ id: run.id, enabled: false })
    rerender({ id: run.id, enabled: true })
    await waitFor(() => expect(result.current.events).toEqual([first, next]))
    expect(getBff).toHaveBeenLastCalledWith(
      `/api/bff/automations/runs/${run.id}/events?after=1`,
      expect.any(AbortSignal)
    )
    rerender({ id: other.runId, enabled: true })
    await waitFor(() => expect(result.current.events).toEqual([other]))
    expect(getBff).toHaveBeenLastCalledWith(
      '/api/bff/automations/runs/another-run/events?after=0',
      expect.any(AbortSignal)
    )
  })

  it('shows the OCR request and response for the selected step occurrence', async () => {
    const exchange: AutomationRunEvent = {
      ...failedEvent,
      type: 'vision.ocr.exchange',
      stepId: 'locate',
      message: 'OCR returned 1 text box(es).',
      data: {
        path: 'steps[0].iterations[2].steps[0]',
        request: { language: 'pl', timeoutMs: 500 },
        response: { httpStatus: 200, detections: [{ text: 'Żappka' }] },
        preview: { dataUrl: 'data:image/jpeg;base64,/9j/2Q==', width: 1, height: 1 }
      }
    }
    vi.mocked(getBff).mockResolvedValue({
      events: [
        exchange,
        {
          ...exchange,
          id: 'event_2',
          sequence: 2,
          message: 'Another iteration',
          data: { path: 'steps[0].iterations[3].steps[0]' }
        }
      ],
      nextAfter: null
    })
    const clear = vi.fn()
    render(
      <RunEvents
        run={{ ...run, status: 'success' }}
        ocrStep={{ stepId: 'locate', path: 'steps[0].iterations[2].steps[0]' }}
        onClearOcrStep={clear}
      />
    )

    fireEvent.click(await screen.findByText(exchange.message))
    expect(await screen.findByText('OCR request')).toBeTruthy()
    expect(screen.getByText('OCR response')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Android screenshot sent for text recognition' })).toBeTruthy()
    expect(screen.queryByText('Another iteration')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show all events' }))
    expect(clear).toHaveBeenCalledOnce()
  })

  it('takes the status of a run from the event that ends it', async () => {
    vi.mocked(getBff).mockResolvedValue({ events: [failedEvent], nextAfter: null })

    render(<RunEvents run={run} />)

    expect(await screen.findByText('Failed')).toBeTruthy()
    expect(screen.getByText('Provider returned an invalid decision.')).toBeTruthy()
  })
  it('says that it reconnects from the moment the stream drops until the next read', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(getBff).mockResolvedValue({ events: [], nextAfter: null })
      vi.mocked(useStreamLive).mockReturnValue(true)
      const { result, rerender } = renderHook(() => useAutomationRunEvents(run))
      expect(result.current.connected).toBe(false)
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(result.current).toMatchObject({ connected: true, streamError: null })

      vi.mocked(useStreamLive).mockReturnValue(false)
      rerender()
      expect(result.current).toMatchObject({ connected: false, streamError: 'Reconnecting to live updates…' })
      await act(() => vi.advanceTimersByTimeAsync(5_000))
      expect(result.current).toMatchObject({ connected: false, streamError: null })

      vi.mocked(getBff).mockRejectedValueOnce(new Error('offline'))
      await act(() => vi.advanceTimersByTimeAsync(5_000))
      expect(result.current.streamError).toBe('Live updates are temporarily unavailable.')
    } finally {
      vi.mocked(useStreamLive).mockReturnValue(false)
      vi.useRealTimers()
    }
  })
  it('describes missing historical events without suggesting a completed run is still active', async () => {
    vi.mocked(getBff).mockResolvedValue({ events: [], nextAfter: null })
    render(<RunEvents run={{ ...run, status: 'failed' }} />)
    expect(await screen.findByText('No recorded events')).toBeTruthy()
    expect(screen.queryByText('Waiting for events')).toBeNull()
  })
  it('reads every page of a recorded run using the last delivered sequence', async () => {
    vi.mocked(getBff)
      .mockResolvedValueOnce({
        events: [{ ...failedEvent, sequence: 1000, type: 'step.completed', message: 'First page step' }],
        nextAfter: 1000
      })
      .mockResolvedValueOnce({
        events: [{ ...failedEvent, id: 'event_terminal', sequence: 1001 }],
        nextAfter: null
      })
    render(<RunEvents run={{ ...run, status: 'failed' }} />)

    expect(await screen.findByText(failedEvent.message)).toBeTruthy()
    expect(screen.getByText('First page step')).toBeTruthy()
    expect(getBff).toHaveBeenLastCalledWith(
      `/api/bff/automations/runs/${run.id}/events?after=1000`,
      expect.any(AbortSignal)
    )
  })
  it('preserves the recorded terminal status while replaying earlier events', async () => {
    vi.mocked(getBff).mockResolvedValue({
      events: [{ ...failedEvent, type: 'run.started', message: 'Automation started.' }],
      nextAfter: null
    })
    render(<RunEvents run={{ ...run, status: 'failed' }} />)
    expect(await screen.findByText('Workflow started')).toBeTruthy()
    expect(screen.getByText('Failed')).toBeTruthy()
  })
  it('says what happened in the active language and keeps text that a person wrote', async () => {
    const event = (sequence: number, patch: Partial<AutomationRunEvent>) => ({
      ...failedEvent,
      id: `event-${sequence}`,
      sequence,
      ...patch
    })
    vi.mocked(getBff).mockResolvedValue({
      events: [
        event(1, { type: 'run.queued', message: 'Automation queued.' }),
        event(2, {
          type: 'run.preparing',
          message: 'Checking the virtual machine.',
          data: { phase: 'checking-virtual-machine' }
        }),
        event(3, { type: 'run.started', message: 'Automation started.' }),
        event(4, {
          type: 'step.completed',
          stepId: 'boot',
          message: 'The machine already runs.',
          data: { uses: 'machine.start' }
        }),
        event(5, { type: 'step.completed', stepId: 'note', message: 'My own note', data: { uses: 'debug.log' } }),
        event(6, {
          type: 'vision.ocr.exchange',
          message: 'OCR returned 2 text box(es).',
          data: { response: { status: 'available', detectionCount: 2 } }
        }),
        event(7, { type: 'run.canceled', message: 'Automation canceled.' })
      ],
      nextAfter: null
    })
    renderWithLocale(<RunEvents run={{ ...run, status: 'canceled' }} />, 'pl')

    const step = await screen.findByText('Ukończono: Uruchom maszynę')
    expect(screen.getByText('Przepływ pracy w kolejce')).toBeVisible()
    expect(screen.getByText('Sprawdzanie maszyny wirtualnej…')).toBeVisible()
    expect(screen.getByText('Przepływ pracy uruchomiony')).toBeVisible()
    expect(screen.getByText('My own note')).toBeVisible()
    expect(screen.getByText('OCR zwróciło 2 pola tekstowe')).toBeVisible()
    expect(screen.getByText('Przepływ pracy anulowany')).toBeVisible()
    expect(screen.queryByText(/Automation|Checking/)).toBeNull()

    expect(screen.queryByText('The machine already runs.')).toBeNull()
    fireEvent.click(step)
    expect(screen.getByText('The machine already runs.')).toBeVisible()
  })
})

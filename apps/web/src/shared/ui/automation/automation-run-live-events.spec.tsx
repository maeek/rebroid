import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { previewRun, previewRunEvent } from '@/shared/testing/automation-preview'
import { AutomationRunEventsPanel } from './automation-run-live-events'
import { AutomationRunStatusBadge } from './automation-run-status-badge'
import { useAutomationRunEvents } from './use-automation-run-events'
import type { AutomationRun, AutomationRunEvent } from '@/shared/contracts/automation'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/shared/model/live/live-events-provider', () => ({
  useStreamLive: vi.fn(() => false),
  useTopicChange: vi.fn()
}))

const run: AutomationRun = previewRun({
  id: 'run_1234567890',
  automationId: 'automation_1',
  ownerUserId: 'user_1',
  targetDeviceId: 'app_1',
  targetProfileMode: 'temporary',
  status: 'queued'
})

const failedEvent: AutomationRunEvent = previewRunEvent({
  id: 'event_1',
  runId: run.id,
  ownerUserId: 'user_1',
  type: 'run.failed',
  message: 'Provider returned an invalid decision.',
  createdAt: '2026-01-01T00:00:01.000Z'
})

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
})

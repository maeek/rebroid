import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { previewRunEvent } from '@/shared/testing/automation-preview'
import { ChatEventView } from './chat-event-view'
import type { AutomationRunEvent } from '@/shared/contracts/automation'

const event = (
  type: AutomationRunEvent['type'],
  message: string,
  data: Record<string, unknown> = {}
): AutomationRunEvent =>
  previewRunEvent({
    id: `event-${type}`,
    runId: 'run',
    ownerUserId: 'owner',
    type,
    message,
    data,
    createdAt: '2020-01-01T00:00:00.000Z'
  })

describe('ChatEventView', () => {
  it('offers one-run approval for allowlisted escalation requests', () => {
    const onApproveEscalation = vi.fn()
    render(
      <ChatEventView
        event={event('ai.guardrail.triggered', 'Raw ADB shell is disabled for this run.', {
          program: 'getprop'
        })}
        onApproveEscalation={onApproveEscalation}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Allow once' }))

    expect(onApproveEscalation).toHaveBeenCalledWith('getprop')
    expect(screen.getByText('Approval queued as a follow-up.')).not.toBeNull()
  })

  it('collapses perception details by default', () => {
    render(
      <ChatEventView
        event={event('ai.perception.observed', 'Screen captured: UI hierarchy failed. OCR failed, 0 text box(es).', {
          uiStatus: 'failed',
          uiError: 'UI hierarchy dump failed.',
          ocrStatus: 'failed',
          ocrTextCount: 0,
          ocrError: 'OCR execution failed.',
          screenKind: 'home',
          width: 1080,
          height: 2340,
          visibleText: ['Google', 'Gallery'],
          visualAffordances: 'Screen hypothesis: home.'
        })}
      />
    )

    expect(screen.getByTestId('perception-disclosure').hasAttribute('open')).toBe(false)
    expect(screen.getByText('Inspected screen')).not.toBeNull()
    expect(screen.getByText('UI failed · OCR failed · Vision: home')).not.toBeNull()
  })
})

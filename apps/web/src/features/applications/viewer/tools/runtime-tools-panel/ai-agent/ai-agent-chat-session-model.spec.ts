import { describe, expect, it } from 'vitest'
import { previewRun, previewRunEvent } from '@/shared/testing/automation-preview'
import { mergeHistoryTurns, mergeRunEventsIntoTurns } from './ai-agent-chat-session-model'
import type { ChatTurn } from './ai-agent-chat-utils'
import type { AutomationRun, AutomationRunEvent } from '@/shared/contracts/automation'

const run = (override: Partial<AutomationRun> = {}): AutomationRun =>
  previewRun({
    automationId: 'automation',
    ownerUserId: 'owner',
    targetDeviceId: 'app',
    createdAt: '2020-01-01T00:00:00.000Z',
    updatedAt: '2020-01-01T00:00:00.000Z',
    ...override
  })

const event = (override: Partial<AutomationRunEvent> = {}): AutomationRunEvent =>
  previewRunEvent({ ownerUserId: 'owner', createdAt: '2020-01-01T00:00:00.000Z', ...override })

const turn = (override: Partial<ChatTurn> = {}): ChatTurn => ({
  id: 'turn-1',
  prompt: 'Prompt',
  status: 'running',
  run: run(),
  events: [],
  ...override
})

describe('ai agent chat session model', () => {
  it('keeps local draft turns while replacing history by run id', () => {
    const draft = turn({ id: 'draft', run: null })
    const stale = turn({ id: 'stale', run: run({ id: 'run-1' }), prompt: 'Old' })
    const fresh = turn({ id: 'fresh', run: run({ id: 'run-1' }), prompt: 'New' })

    expect(mergeHistoryTurns([draft, stale], [fresh])).toEqual([fresh, draft])
  })

  it('deduplicates run events and projects terminal status', () => {
    const updated = mergeRunEventsIntoTurns(
      [
        turn({
          status: 'running',
          run: run({ id: 'run-1', status: 'running' }),
          events: [event({ id: 'event-1', sequence: 2, message: 'old' })]
        })
      ],
      'run-1',
      [
        event({ id: 'event-2', sequence: 1, type: 'run.started' }),
        event({ id: 'event-1', sequence: 2, type: 'run.completed', message: 'new' })
      ]
    )

    expect(updated[0]).toMatchObject({
      status: 'success',
      run: { status: 'success' },
      events: [{ id: 'event-2' }, { id: 'event-1', message: 'new' }]
    })
  })
})

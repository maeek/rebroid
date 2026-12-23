import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { contractObject } from '../response-schema'
import { automationRunEventPageSchema, automationRunSchema } from './schemas'
import type { AutomationRun, AutomationRunEvent } from '@/shared/contracts/automation'

// Matches the run fixture used by the AI agent chat session spec.
const run = {
  id: 'run_1',
  automationId: 'automation_1',
  automationTriggerId: null,
  ownerUserId: 'user_1',
  targetDeviceId: 'app_1',
  targetKind: 'managed',
  targetProfileMode: 'temporary',
  targetProfileName: null,
  trigger: 'manual',
  status: 'success',
  startedAt: null,
  completedAt: null,
  stepResults: [],
  error: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
} satisfies AutomationRun

const userEvent = {
  id: 'event_1',
  runId: 'run_1',
  ownerUserId: 'user_1',
  sequence: 1,
  type: 'ai.user.message',
  stepId: null,
  parentStepId: null,
  message: 'Find Downloads',
  data: { clientMessageId: 'turn_1' },
  createdAt: '2026-01-01T00:00:00.000Z'
} satisfies AutomationRunEvent

describe('automation response schemas', () => {
  it('accepts workflow runs and event pages', () => {
    expect(automationRunSchema.parse(run)).toEqual(run)
    expect(automationRunEventPageSchema.parse({ events: [userEvent], nextAfter: null })).toEqual({
      events: [userEvent],
      nextAfter: null
    })
    expect(automationRunSchema.safeParse({ ...run, stepResults: null }).success).toBe(false)
  })

  it('fails to compile when a schema drifts from its contract type', () => {
    type Contract = { id: string; count: number | null }

    const valid = contractObject<Contract>()({ id: z.string(), count: z.number().nullable() })
    // @ts-expect-error The shape omits the contract's `count` key.
    contractObject<Contract>()({ id: z.string() })
    // @ts-expect-error The shape does not accept the contract's null `count`.
    contractObject<Contract>()({ id: z.string(), count: z.number() })

    expect(valid.parse({ id: 'a', count: null, extra: true })).toEqual({ id: 'a', count: null, extra: true })
  })
})

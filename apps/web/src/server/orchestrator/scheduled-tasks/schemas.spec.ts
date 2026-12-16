import { describe, expect, it } from 'vitest'
import { scheduledTaskActionSchema } from './schemas'

describe('scheduled task action schema', () => {
  it('parses action types it does not know, with the label the orchestrator sends', () => {
    expect(
      scheduledTaskActionSchema.parse({
        type: 'start_virtual_machine',
        label: 'Start a machine',
        description: 'Starts it.'
      })
    ).toEqual({ type: 'start_virtual_machine', label: 'Start a machine', description: 'Starts it.' })
  })

  it.each(['', 'x'.repeat(81), 3])('rejects an empty, oversized or non-string type (%s)', type => {
    expect(scheduledTaskActionSchema.safeParse({ type, label: 'L', description: 'D' }).success).toBe(false)
  })
})

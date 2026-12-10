import { describe, expect, it } from 'vitest'
import { previewAuditEvent } from '../activity-preview-data'
import { activityEventDataFields, activityEventSummary } from './activity-event-presentation'

describe('activity event presentation', () => {
  it('summarizes events whose action ends in a known verb', () => {
    expect(activityEventSummary(previewAuditEvent)).toBe('Alex Morgan updated Nightly inventory sync')
    expect(activityEventSummary({ ...previewAuditEvent, outcome: 'failure' })).toBe(
      'Alex Morgan could not update Nightly inventory sync'
    )
    expect(activityEventSummary({ ...previewAuditEvent, action: 'auth.login.success' })).toBeNull()
  })

  it('lists recorded fields with readable durations and sizes', () => {
    expect(
      activityEventDataFields({
        longOperationTimeoutMs: 1_800_000,
        slowRequestWarningMs: 5000,
        reclaimedBytes: 1_288_490_188,
        name: 'nightly',
        schedule: { time: '03:00' }
      })
    ).toEqual([
      { key: 'longOperationTimeoutMs', value: '1800000', hint: '30 min' },
      { key: 'slowRequestWarningMs', value: '5000', hint: '5 s' },
      { key: 'reclaimedBytes', value: '1288490188', hint: '1.20 GB' },
      { key: 'name', value: 'nightly' },
      { key: 'schedule', value: '{"time":"03:00"}' }
    ])
  })
})

import { describe, expect, it } from 'vitest'
import { runTriggerLabel } from './workflow-run-draft'

describe('runTriggerLabel', () => {
  const labels: Partial<Record<string, string>> = { manual: 'Manual', schedule: 'Scheduled' }

  it('labels a run of unsaved editor changes as a draft test', () => {
    expect(runTriggerLabel({ trigger: 'manual', draft: true }, labels)).toBe('Draft test')
  })

  it('uses the trigger label, or the raw trigger, for saved-workflow runs', () => {
    expect(runTriggerLabel({ trigger: 'schedule' }, labels)).toBe('Scheduled')
    expect(runTriggerLabel({ trigger: 'webhook', draft: false }, labels)).toBe('webhook')
  })
})

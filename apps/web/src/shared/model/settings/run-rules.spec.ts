import { managementActions } from '@rebroid/core/automation/management/actions.generated'
import { describe, expect, it } from 'vitest'
import { assistantRuleIds } from './assistant-rules'
import { limitAreasOf, neverFromWebhook } from './run-rules'

const rulesOf = (trigger: 'schedule' | 'webhook') =>
  limitAreasOf(trigger)
    .flatMap(({ rules }) => rules.map(({ id }) => id))
    .toSorted()

describe('the rules that limit runs', () => {
  it('are those that a management step has', () => {
    const used = new Set(Object.values(managementActions).map(({ rule }) => rule))
    expect(rulesOf('schedule')).toEqual(assistantRuleIds.filter(id => used.has(id)).toSorted())
  })

  it('leave out what no webhook can do', () => {
    expect(rulesOf('webhook')).toEqual(rulesOf('schedule').filter(id => !neverFromWebhook(id)))
  })
})

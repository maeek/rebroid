import { describe, expect, it } from 'vitest'
import { initialUsageSelection, reconcileUsageSelection, toggleUsageOption } from './usage-selection'
import type { UsageSetupOption } from '@/shared/contracts/feature-flags'

const option = (overrides: Partial<UsageSetupOption> & Pick<UsageSetupOption, 'id'>): UsageSetupOption => ({
  flags: [],
  support: { status: 'available', message: '' },
  selectable: true,
  selected: true,
  requires: [],
  ...overrides
})

const options = [
  option({ id: 'android', requires: ['docker'] }),
  option({ id: 'docker' }),
  option({ id: 'virtual-machines', selected: false })
]

describe('usage selection', () => {
  it('forgets the reason once Android is selected again', () => {
    const cleared = toggleUsageOption(options, initialUsageSelection(options), 'docker')
    expect(toggleUsageOption(options, cleared, 'android')).toEqual({ selected: ['android', 'docker'], clearedBy: {} })
  })

  it('drops options that a fresh check made unavailable', () => {
    const checked = [options[0]!, option({ id: 'docker', selectable: false }), options[2]!]
    expect(reconcileUsageSelection(checked, initialUsageSelection(options))).toEqual({
      selected: [],
      clearedBy: { android: 'docker' }
    })
  })
})

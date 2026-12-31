import { describe, expect, it } from 'vitest'
import { emptyModel } from './provider-form-model'
import { normalizeModelDefaults } from './provider-model-usage'

describe('provider model purposes and defaults', () => {
  it('assigns each default to its selected row while draft model IDs overlap', () => {
    const models = [{ ...emptyModel(), enabled: false }, emptyModel(), { ...emptyModel(), roles: ['vision' as const] }]
    expect(normalizeModelDefaults(models).map(model => model.defaultFor)).toEqual([
      [],
      ['controller', 'planner'],
      ['vision']
    ])
  })
})

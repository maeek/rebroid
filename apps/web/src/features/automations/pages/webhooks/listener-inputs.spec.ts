import { describe, expect, it } from 'vitest'
import { listenerBindings, listenerDraft } from './listener-inputs'

describe('listener bindings', () => {
  it('are plain objects, which a Server Action can receive', () => {
    const inputs = [
      { key: 'release', type: 'text' as const },
      { key: 'note', type: 'text' as const },
      { key: 'signingKey', type: 'secret' as const }
    ]
    const draft = {
      ...listenerDraft(),
      release: { source: 'payload' as const, value: '/tag', replace: false },
      note: { source: 'saved' as const, value: 'nightly', replace: false },
      signingKey: { source: 'saved' as const, value: 'sample', replace: true }
    }
    const { mappings, values, secretChanges } = listenerBindings(inputs, draft)
    expect({ mappings, values, secretChanges }).toEqual({
      mappings: { release: '/tag' },
      values: { note: 'nightly' },
      secretChanges: { signingKey: 'sample' }
    })
    for (const sent of [mappings, values, secretChanges]) expect(Object.getPrototypeOf(sent)).toBe(Object.prototype)
  })
})

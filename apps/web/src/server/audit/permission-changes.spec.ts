import { describe, expect, it } from 'vitest'
import { permissionChanges } from './permission-changes'

describe('permissionChanges', () => {
  it('names what was granted, denied and unset, and nothing that stayed', () => {
    expect(
      permissionChanges(
        { 'applications:start': true, 'applications:stop': true, 'applications:create': false },
        { 'applications:start': true, 'applications:stop': false, 'applications:delete': true }
      )
    ).toEqual({
      granted: ['applications:delete'],
      denied: ['applications:stop'],
      unset: ['applications:create']
    })
  })

  it('is absent when no permission changed', () => {
    expect(permissionChanges({ 'applications:start': true }, { 'applications:start': true })).toBeUndefined()
  })
})

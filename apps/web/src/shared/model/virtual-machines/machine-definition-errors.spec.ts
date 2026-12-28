import { describe, expect, it } from 'vitest'
import { definitionErrorKey, groupDefinitionErrors } from './machine-definition-errors'

describe('machine definition error keys', () => {
  it.each([
    ['disk:vda', 'bus', 'disk:vda/bus'],
    ['interface:52:54:00:aa:bb:cc', null, 'interface:52:54:00:aa:bb:cc/'],
    [null, 'vcpus', '/vcpus'],
    [null, null, '/']
  ])('names %s and %s as %s', (deviceId, field, key) => {
    expect(definitionErrorKey(deviceId, field)).toBe(key)
  })

  it('groups codes once per key', () => {
    expect(
      groupDefinitionErrors([
        { deviceId: 'disk:vda', field: 'bus', code: 'invalid' },
        { deviceId: 'disk:vda', field: 'bus', code: 'invalid' },
        { deviceId: 'disk:vda', field: 'bus', code: 'required' }
      ])
    ).toEqual({ 'disk:vda/bus': ['invalid', 'required'] })
  })
})

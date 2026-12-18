import { describe, expect, it } from 'vitest'
import { definitionErrorKey, groupDefinitionErrors, parseDefinitionErrorKey } from './machine-definition-errors'

describe('machine definition error keys', () => {
  it.each([
    ['disk:vda', 'bus'],
    ['interface:52:54:00:aa:bb:cc', null],
    [null, 'vcpus'],
    [null, null]
  ])('round-trips %s and %s', (deviceId, field) => {
    expect(parseDefinitionErrorKey(definitionErrorKey(deviceId, field))).toEqual({ deviceId, field })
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

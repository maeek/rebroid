import { expect, it } from 'vitest'
import { resourceMachineHref } from './resource-machine'

it('leads to the page of the kind of machine that owns a resource', () => {
  expect(resourceMachineHref({ 'com.rebroid.kind': 'container-workspace' }, 'one')).toBe('/machines/containers/one')
  expect(resourceMachineHref({ 'com.rebroid.kind': 'android' }, 'one')).toBe('/machines/android/one')
  expect(resourceMachineHref({}, 'one')).toBe('/machines/android/one')
})

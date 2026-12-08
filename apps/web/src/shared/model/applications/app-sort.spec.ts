import { expect, it } from 'vitest'
import { compareAppNames } from './app-sort'

it('orders app names naturally and breaks ties by id', () => {
  const apps = [
    { id: 'b', name: 'Device 10' },
    { id: 'c', name: 'device 2' },
    { id: 'a', name: 'Device 2' }
  ]
  expect(apps.toSorted(compareAppNames).map(app => app.id)).toEqual(['a', 'c', 'b'])
})

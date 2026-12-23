import { expect, it } from 'vitest'
import { historyQueryFromSearchParams } from './workflow-grid-query'

it('filters the run history by a container with the longest name there can be', () => {
  const name = 'c'.repeat(255)
  expect(historyQueryFromSearchParams({ targetDeviceId: name, targetHostId: 'container-engine' })).toMatchObject({
    targetDeviceId: name,
    targetHostId: 'container-engine'
  })
  expect(historyQueryFromSearchParams({ targetDeviceId: `${name}c` }).targetDeviceId).toBe(name)
})

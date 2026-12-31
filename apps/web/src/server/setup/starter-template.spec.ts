import { expect, it } from 'vitest'
import { starterTemplate } from './starter-template'

const image = { id: 'firefox', name: 'Firefox', defaults: { memoryMb: 4_096, cpus: 2 } } as const

it('stays within a small server', () => {
  expect(starterTemplate(image, { maxOpen: 4, maxMemoryMb: 2_048, maxCpus: 1 }).settings).toMatchObject({
    memoryMb: 2_048,
    cpus: 1
  })
})

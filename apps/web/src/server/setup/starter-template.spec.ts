import { saveWorkspaceTemplateSchema } from '@rebroid/core/contracts/container-workspaces'
import { expect, it } from 'vitest'
import { starterTemplate } from './starter-template'

const image = { id: 'firefox', name: 'Firefox', defaults: { memoryMb: 4_096, cpus: 2 } } as const

it('makes a template that the editor would accept', () => {
  const template = starterTemplate(image, { maxOpen: 4, maxMemoryMb: 16_384, maxCpus: 8 })
  expect(saveWorkspaceTemplateSchema.safeParse(template).error).toBeUndefined()
  expect(template).toMatchObject({ name: 'Firefox', audience: 'everyone', settings: { memoryMb: 4_096, cpus: 2 } })
})

it('stays within a small server', () => {
  expect(starterTemplate(image, { maxOpen: 4, maxMemoryMb: 2_048, maxCpus: 1 }).settings).toMatchObject({
    memoryMb: 2_048,
    cpus: 1
  })
})

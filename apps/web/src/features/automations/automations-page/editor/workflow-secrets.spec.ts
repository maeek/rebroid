import { describe, expect, it } from 'vitest'
import { secretsOnSave } from './workflow-secrets'
import type { WorkflowInputDeclaration } from '@rebroid/core/automation/definition'

const input = (key: string, type: string) => ({ key, type }) as WorkflowInputDeclaration

describe('secretsOnSave', () => {
  it('deletes a saved secret that is no longer declared as one', () => {
    const declarations = [input('token', 'secret'), input('pin', 'string')]
    expect(secretsOnSave(['token', 'pin', 'gone'], declarations, {}).removed).toEqual(['pin', 'gone'])
  })

  it('sends only the values of secrets that the workflow declares', () => {
    const declarations = [input('token', 'secret'), input('kept', 'secret'), input('name', 'string')]
    expect(secretsOnSave([], declarations, { token: 'a', name: 'b', gone: 'c' }).changed).toEqual({ token: 'a' })
  })
})

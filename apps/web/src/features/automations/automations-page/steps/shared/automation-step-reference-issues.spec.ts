import { describe, expect, it } from 'vitest'
import { defaultConditionStep, defaultRepeatStep, defaultStep, defaultSwitchStep } from '../../editor/builder-utils'
import { collectStepReferenceIssues } from './automation-step-reference-issues'
import type { AutomationCommand } from '@/shared/contracts/automation'

const output = (stepId: string) => ({ source: 'stepOutput' as const, stepId, outputKey: 'summary' })
const actionWithReference = (stepId: string) => ({
  ...defaultStep('debug.log'),
  withJson: JSON.stringify({ message: { $ref: output(stepId) } })
})

describe('workflow step reference issues', () => {
  it('reports consumers inside collapsed branches and keeps parent outputs available to condition and switch branches', () => {
    const producer = { ...defaultStep('flow.wait'), id: 'producer' }
    const inThen = actionWithReference('gate')
    const inElse = actionWithReference(producer.id)
    const inCase = actionWithReference('choice')
    const condition = { ...defaultConditionStep(), id: 'gate', thenSteps: [producer, inThen], elseSteps: [inElse] }
    const choose = {
      ...defaultSwitchStep(),
      id: 'choice',
      cases: [{ clientKey: 'case', value: true, steps: [inCase] }]
    }

    const issues = collectStepReferenceIssues([condition, choose])
    expect([...issues.keys()]).toEqual([inElse.clientKey])
    expect(issues.get(inElse.clientKey)?.ancestors).toEqual([condition.clientKey])
  })

  it.each([
    ['debug.log', 'message', 'string', { $input: 'release' }, true],
    ['debug.log', 'message', 'string', { $input: 'absent' }, false],
    ['debug.log', 'message', 'string', { $input: 'pin' }, false],
    ['android.assertTextExists', 'text', 'string', { $input: 'pin' }, true],
    ['flow.wait', 'durationMs', 'integer', { $input: 'release' }, false],
    ['ai.run', 'prompt', 'string', { $input: 'release' }, false],
    ['debug.log', 'message', 'string', { $input: 'release', extra: true }, false],
    ['debug.log', 'message', 'string', { $input: 5 }, false]
  ] as const)('checks a nested %s.%s (%s) binding %j', (uses, field, type, binding, valid) => {
    const command: AutomationCommand = {
      uses,
      label: uses,
      description: '',
      requiredPermissions: [],
      administratorOnly: false,
      needs: ['android'],
      inputSchema: { properties: { [field]: { type } } },
      outputs: [],
      editor: { inputDefaults: {}, inputFieldOrder: [field], yamlSnippetFields: [] }
    }
    const consumer = { ...defaultStep(uses), withJson: JSON.stringify({ [field]: binding }) }
    const branch = { ...defaultRepeatStep(), steps: [consumer] }
    const issues = collectStepReferenceIssues(
      [branch],
      [command],
      [
        { key: 'release', type: 'text' },
        { key: 'pin', type: 'secret' }
      ]
    )
    if (valid) expect(issues.size).toBe(0)
    else {
      expect(issues.get(consumer.clientKey)).toMatchObject({
        ancestors: [branch.clientKey],
        issues: [{ field: { kind: 'source', key: field } }]
      })
    }
  })
})

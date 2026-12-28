import { describe, expect, it } from 'vitest'
import { cloneAutomationStep, readAutomationStepFromText } from './automation-step-clipboard'
import { rewriteAutomationStepReferences } from './automation-step-reference-rewrite'
import { parseStepInput } from './automation-step-utils'
import type { AutomationStepForm } from '../../editor/step-form'

const actionStep = (id: string, withJson = '{}') => ({
  kind: 'action' as const,
  clientKey: `key-${id}`,
  id,
  uses: 'android.viewerCommand',
  withJson
})

const output = (stepId: string) => ({ source: 'stepOutput' as const, stepId, outputKey: 'summary' })

describe('automation step clipboard', () => {
  it('renames pasted step ids against existing workflow ids', () => {
    const step = actionStep('wake-device')
    const existing = [actionStep('wake-device'), actionStep('wake-device-copy')]

    expect(cloneAutomationStep(step, existing).id).toBe('wake-device-copy-2')
  })

  it('avoids the ids of steps inside every kind of block', () => {
    const base = { clientKey: 'block', id: 'block' }
    const inside = [actionStep('tap'), actionStep('tap-copy')]
    const blocks: AutomationStepForm[] = [
      { ...base, kind: 'condition', condition: { groups: [] }, thenSteps: inside, elseSteps: [] },
      { ...base, kind: 'condition', condition: { groups: [] }, thenSteps: [], elseSteps: inside },
      {
        ...base,
        kind: 'switch',
        value: output('source'),
        cases: [{ clientKey: 'case', value: 'a', steps: inside }],
        defaultSteps: []
      },
      { ...base, kind: 'switch', value: output('source'), cases: [], defaultSteps: inside },
      {
        ...base,
        kind: 'repeat',
        mode: 'count',
        count: 2,
        while: { groups: [] },
        maxIterations: 2,
        steps: inside
      },
      { ...actionStep('block'), outcomes: { onFailure: { steps: inside } } }
    ]
    for (const block of blocks) expect(cloneAutomationStep(actionStep('tap'), [block]).id).toBe('tap-copy-2')
  })

  it('gives the steps an older Rebroid copied their new names, in every branch', () => {
    const old = (id: string, uses: string, withJson = '{}') => ({ ...actionStep(id, withJson), uses })
    const task = { prompt: 'Check', capabilities: ['android.getClipboard', 'clipboard.read', 'android.key'] }
    const step: AutomationStepForm = {
      kind: 'condition',
      clientKey: 'branch',
      id: 'branch',
      condition: { groups: [] },
      thenSteps: [
        {
          ...old('wait', 'android.wait', '{"durationMs":5}'),
          outcomes: { onFailure: { steps: [old('keep', 'artifact.saveScreenshot')] } }
        }
      ],
      elseSteps: [old('agent', 'ai.run', JSON.stringify(task)), old('broken', 'ai.run', '{')]
    }
    const pasted = readAutomationStepFromText(JSON.stringify({ type: 'rebroid.workflow.step', version: 1, step }), [])
    expect(pasted).toMatchObject({
      thenSteps: [
        {
          uses: 'flow.wait',
          withJson: '{"durationMs":5}',
          outcomes: { onFailure: { steps: [{ uses: 'screen.capture' }] } }
        }
      ],
      elseSteps: [{ uses: 'ai.run' }, { uses: 'ai.run', withJson: '{' }]
    })
    const agent = pasted?.kind === 'condition' ? pasted.elseSteps[0] : undefined
    if (agent?.kind !== 'action') throw new Error('Expected the agent step')
    expect(parseStepInput(agent)).toEqual({ prompt: 'Check', capabilities: ['clipboard.read', 'android.key'] })
  })

  it('brings a step back with every field, also one that is not finished', () => {
    const steps: AutomationStepForm[] = [
      {
        ...actionStep('tap'),
        uiState: { customKeys: true },
        timeoutMs: 500,
        outcomes: { onSuccess: 'stop', onTimeout: { steps: [actionStep('retry')] } }
      },
      {
        kind: 'switch',
        clientKey: 'switch',
        id: 'switch',
        value: { source: 'literal' },
        cases: [{ clientKey: 'case', value: undefined, steps: [] }],
        defaultSteps: []
      },
      {
        kind: 'repeat',
        clientKey: 'repeat',
        id: 'repeat',
        mode: 'while',
        count: 1,
        while: { groups: [{ conditions: [{ value: output('tap'), operator: 'equals', compare: output('tap') }] }] },
        maxIterations: 3,
        steps: [{ kind: 'ref', clientKey: 'ref', id: 'ref', target: 'tap', maxJumps: 2 }]
      }
    ]
    const withoutKeys = (step: unknown) =>
      JSON.stringify(step, (key, value: unknown) => (key === 'clientKey' ? 0 : value))
    for (const step of steps) {
      const text = JSON.stringify({ type: 'rebroid.workflow.step', version: 1, step })
      const pasted = readAutomationStepFromText(text, [])
      expect(JSON.parse(withoutKeys(pasted))).toEqual(JSON.parse(withoutKeys(cloneAutomationStep(step, []))))
    }
  })

  it.each([
    ['another kind of clipboard text', 'not json'],
    ['another version', JSON.stringify({ type: 'rebroid.workflow.step', version: 2, step: actionStep('tap') })],
    [
      'a damaged branch',
      JSON.stringify({
        type: 'rebroid.workflow.step',
        version: 1,
        step: { ...actionStep('tap'), outcomes: { onFailure: { steps: [{ kind: 'action' }] } } }
      })
    ]
  ])('refuses %s', (_name, text) => {
    expect(readAutomationStepFromText(text, [])).toBeNull()
  })

  it('renames nested pasted step ids', () => {
    const step: AutomationStepForm = {
      kind: 'repeat',
      clientKey: 'repeat-key',
      id: 'repeat',
      mode: 'count',
      count: 2,
      while: { groups: [] },
      maxIterations: 2,
      steps: [actionStep('wake-device')]
    }
    const existing = [actionStep('repeat'), actionStep('repeat-copy'), actionStep('wake-device-copy')]
    const next = cloneAutomationStep(step, existing)

    expect(next.id).toBe('repeat-copy-2')
    expect(next.kind === 'repeat' ? next.steps[0]?.id : null).toBe('wake-device-copy-2')
  })

  it('remaps references inside a duplicate and preserves external references with colliding IDs', () => {
    const producer = actionStep('source')
    const consumer = actionStep(
      'consumer',
      JSON.stringify({
        path: { $ref: output('source') },
        contentBase64: { $ref: output('source-copy') }
      })
    )
    const external = actionStep('source-copy')
    const branch: AutomationStepForm = {
      kind: 'condition',
      clientKey: 'branch-key',
      id: 'branch',
      condition: { groups: [{ conditions: [{ value: output('source-copy'), operator: 'exists' }] }] },
      thenSteps: [producer, consumer],
      elseSteps: []
    }
    const clone = cloneAutomationStep(branch, [external, branch])
    if (clone.kind !== 'condition' || clone.thenSteps[1]?.kind !== 'action') throw new Error('Expected a copied branch')
    expect(clone.thenSteps[0]?.id).toBe('source-copy-2')
    expect(parseStepInput(clone.thenSteps[1])).toEqual({
      path: { $ref: output('source-copy-2') },
      contentBase64: { $ref: output('source-copy') }
    })
    expect(clone.condition).toEqual(branch.condition)
    const renamed = rewriteAutomationStepReferences([consumer], new Map([['source', 'renamed']]))[0]
    if (renamed?.kind !== 'action') throw new Error('Expected the consuming step')
    expect(parseStepInput(renamed)).toMatchObject({ path: { $ref: output('renamed') } })
  })
})

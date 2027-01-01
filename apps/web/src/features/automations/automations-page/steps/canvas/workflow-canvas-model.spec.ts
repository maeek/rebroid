import { describe, expect, it } from 'vitest'
import { defaultAlwaysStep, defaultMachinesStep, defaultRefStep } from '../../editor/builder-utils'
import { layoutWorkflowCanvas } from './workflow-canvas-model'
import type { AutomationStepForm } from '../../editor/step-form'

const action = (id: string): AutomationStepForm => ({
  kind: 'action',
  clientKey: `key-${id}`,
  id,
  uses: 'debug.log',
  withJson: '{}'
})

const ref = (id: string, target: string): AutomationStepForm => ({
  ...defaultRefStep(target),
  clientKey: `key-${id}`,
  id
})

const condition = (id: string, thenSteps: AutomationStepForm[], elseSteps: AutomationStepForm[] = []) =>
  ({
    kind: 'condition',
    clientKey: `key-${id}`,
    id,
    condition: { groups: [] },
    thenSteps,
    elseSteps
  }) satisfies AutomationStepForm

const edgeIds = (steps: AutomationStepForm[]) =>
  layoutWorkflowCanvas(steps)
    .edges.map(edge => `${edge.kind} ${edge.source} -> ${edge.target}`)
    .sort()

describe('layoutWorkflowCanvas', () => {
  it('draws a sequence from start to an add placeholder, with an insert point between steps', () => {
    const layout = layoutWorkflowCanvas([action('open'), action('tap')])

    expect(layout.edges.map(edge => [edge.source, edge.target, edge.insert])).toEqual([
      ['canvas:start', 'key-open', { listId: 'root', index: 0 }],
      ['key-open', 'key-tap', { listId: 'root', index: 1 }],
      ['key-tap', 'add:root:end', undefined]
    ])
    expect(layout.nodes.at(-1)).toMatchObject({ kind: 'add', insert: { listId: 'root', index: 2 } })
    const [start, open, tap, end] = layout.nodes
    expect(start.y).toBeLessThan(open.y)
    expect(open.y).toBeLessThan(tap.y)
    expect(tap.y).toBeLessThan(end.y)
    expect(open.x + open.width / 2).toBe(start.x + start.width / 2)
  })

  it('draws a ref as a node with a jump edge back to its target', () => {
    const steps = [action('open'), condition('check', [ref('retry', 'open')])]
    const layout = layoutWorkflowCanvas(steps)

    expect(layout.nodes.find(node => node.id === 'key-retry')?.kind).toBe('ref')
    expect(layout.edges.filter(edge => edge.kind === 'jump')).toEqual([
      {
        id: 'jump:key-retry',
        source: 'key-retry',
        target: 'key-open',
        kind: 'jump',
        label: 'up to 3×',
        refKey: 'key-retry'
      }
    ])
    expect(layout.brokenRefs).toEqual([])
  })
})

describe('layoutWorkflowCanvas at the end', () => {
  const always = (id: string, steps: AutomationStepForm[]) => ({ ...defaultAlwaysStep(steps), clientKey: `key-${id}` })

  it('adds steps before the block that always runs, never after it', () => {
    const layout = layoutWorkflowCanvas([action('open'), always('end', [action('clean')])])
    const places = [
      ...layout.edges.flatMap(({ insert }) => insert ?? []),
      ...layout.nodes.flatMap(node => (node.kind === 'add' ? [node.insert] : []))
    ]
    expect(places.filter(({ listId }) => listId === 'root').map(({ index }) => index)).toEqual([0, 1])
  })

  it('lets the block on machines go on after its own end, without a place to add behind it', () => {
    const machines: AutomationStepForm = {
      ...defaultMachinesStep('android'),
      clientKey: 'key-machines',
      steps: [action('tap'), always('inner', [action('close')])]
    }
    const layout = layoutWorkflowCanvas([machines, action('after')])
    expect(layout.edges.some(({ target }) => target === 'key-after')).toBe(true)
    const inner = layout.nodes.find(({ id }) => id === 'key-close')
    const after = layout.nodes.find(({ id }) => id === 'key-after')
    expect(inner && after && inner.y < after.y).toBe(true)
    expect(layout.edges.flatMap(({ insert }) => insert ?? []).filter(({ index }) => index === 2)).toEqual([])
  })
})

describe('layoutWorkflowCanvas outcomes', () => {
  const withOutcomes = (id: string, outcomes: Extract<AutomationStepForm, { kind: 'action' }>['outcomes']) =>
    ({ ...action(id), outcomes }) as AutomationStepForm

  it('ends stop and fail outcomes in terminal nodes and passes continue beside the flow', () => {
    const layout = layoutWorkflowCanvas([withOutcomes('tap', { onFailure: 'continue', onTimeout: 'fail' })])
    expect(layout.nodes.find(node => node.kind === 'end')).toMatchObject({
      id: 'end:key-tap:onTimeout',
      action: 'fail',
      stepKey: 'key-tap'
    })
    expect(edgeIds([withOutcomes('tap', { onFailure: 'continue', onTimeout: 'fail' })])).toEqual(
      [
        'flow canvas:start -> key-tap',
        'flow join:key-tap -> add:root:end',
        'flow key-tap -> end:key-tap:onTimeout',
        'flow key-tap -> join:key-tap',
        'flow key-tap -> pass:key-tap:onFailure',
        'flow pass:key-tap:onFailure -> join:key-tap'
      ].sort()
    )
  })
})

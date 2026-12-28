import { describe, expect, it } from 'vitest'
import { defaultRefStep } from '../../editor/builder-utils'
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

  it('fans a condition into labelled branches that meet at a junction', () => {
    const layout = layoutWorkflowCanvas([condition('check', [action('retry')]), action('done')])

    expect(edgeIds([condition('check', [action('retry')]), action('done')])).toEqual(
      [
        'flow canvas:start -> key-check',
        'flow key-check -> key-retry',
        'flow key-check -> add:key-check:else',
        'flow key-retry -> join:key-check',
        'flow add:key-check:else -> join:key-check',
        'flow join:key-check -> key-done',
        'flow key-done -> add:root:end'
      ].sort()
    )
    expect(layout.edges.find(edge => edge.target === 'key-retry')?.label).toBe('Then')
    // The edge into the junction appends to its branch; the empty branch has a placeholder instead.
    expect(layout.edges.find(edge => edge.source === 'key-retry')?.insert).toEqual({
      listId: 'key-check:then',
      index: 1
    })
    const retry = layout.nodes.find(node => node.id === 'key-retry')!
    const placeholder = layout.nodes.find(node => node.id === 'add:key-check:else')!
    expect(retry.y).toBe(placeholder.y)
    expect(retry.x + retry.width).toBeLessThan(placeholder.x)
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

  it('reports a ref whose target is missing', () => {
    expect(layoutWorkflowCanvas([action('open'), ref('retry', 'gone')]).brokenRefs).toEqual(['key-retry'])
  })
})

describe('layoutWorkflowCanvas outcomes', () => {
  const withOutcomes = (id: string, outcomes: Extract<AutomationStepForm, { kind: 'action' }>['outcomes']) =>
    ({ ...action(id), outcomes }) as AutomationStepForm

  it('draws the success path down and a failure branch to the right that rejoins the flow', () => {
    const layout = layoutWorkflowCanvas([
      withOutcomes('tap', { onFailure: { steps: [action('back')] } }),
      action('after')
    ])
    const byId = new Map(layout.nodes.map(node => [node.id, node]))
    expect(edgeIds([withOutcomes('tap', { onFailure: { steps: [action('back')] } }), action('after')])).toEqual([
      'flow canvas:start -> key-tap',
      'flow join:key-tap -> key-after',
      'flow key-after -> add:root:end',
      'flow key-back -> join:key-tap',
      'flow key-tap -> join:key-tap',
      'flow key-tap -> key-back'
    ])
    const failure = layout.edges.find(edge => edge.target === 'key-back')
    expect(failure).toMatchObject({
      outcome: 'failure',
      label: 'Failed',
      insert: { listId: 'key-tap:onFailure', index: 0 }
    })
    expect(layout.edges.find(edge => edge.id === 'flow:key-tap->join:key-tap')).toMatchObject({ outcome: 'success' })
    const tap = byId.get('key-tap')!
    const back = byId.get('key-back')!
    expect(back.x).toBeGreaterThan(tap.x + tap.width)
    expect(back.y).toBeGreaterThan(tap.y)
  })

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

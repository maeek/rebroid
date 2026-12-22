import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultStep } from '../../editor/builder-utils'
import { WorkflowStepsEditor } from './workflow-steps-editor'
import type { AutomationCommand } from '@/shared/contracts/automation'

// Every step card renders its last-run status once, so counting those counts step card renders.
const cardRenders = vi.hoisted(() => ({ count: 0 }))
vi.mock('../run-status/workflow-last-run', async importOriginal => ({
  ...(await importOriginal<typeof import('../run-status/workflow-last-run')>()),
  StepLastRunStatus: () => {
    cardRenders.count += 1
    return null
  }
}))

const commands: AutomationCommand[] = [
  {
    uses: 'debug.log',
    label: 'Log message',
    description: 'Write a message.',
    requiredPermissions: [],
    administratorOnly: false,
    needs: ['android'],
    inputSchema: {},
    outputs: [],
    editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] }
  }
]

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 50)))

const steps = Array.from({ length: 300 }, (_, index) => ({
  ...defaultStep('debug.log', index + 1, `step-${index}`),
  id: `step-${index}`
}))

const renderCanvas = (selectedStepKey: string | null, workflow = steps) => (
  <WorkflowStepsEditor
    steps={workflow}
    commands={commands}
    selectedStepKey={selectedStepKey}
    yamlStepKey={null}
    onSelectStep={() => undefined}
    onYamlStepKeyChange={() => undefined}
    onChange={() => undefined}
    onStepChange={() => undefined}
  />
)

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  // jsdom has no layout, so fitting and panning would compute nonsense positions: keep the default viewport.
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  // jsdom lays nothing out; give the canvas a screen-sized box so xyflow has a viewport to cull against.
  for (const [property, size] of [
    ['offsetWidth', 1280],
    ['clientWidth', 1280],
    ['offsetHeight', 800],
    ['clientHeight', 800]
  ] as const) {
    vi.spyOn(HTMLElement.prototype, property, 'get').mockReturnValue(size)
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('workflow canvas rendering', () => {
  it('draws only the steps on screen', async () => {
    render(renderCanvas(null))
    await settle()
    expect(cardRenders.count).toBeGreaterThan(0)
    expect(cardRenders.count).toBeLessThan(steps.length / 10)
  })

  it('re-renders only the card a selection or an edit changes', async () => {
    const view = render(renderCanvas(null))
    await settle()

    cardRenders.count = 0
    view.rerender(renderCanvas('step-1'))
    await settle()
    expect(cardRenders.count).toBe(1)

    cardRenders.count = 0
    const edited = steps.map((step, index) => (index === 1 ? { ...step, withJson: '{"message":"Edited"}' } : step))
    view.rerender(renderCanvas('step-1', edited))
    await settle()
    expect(cardRenders.count).toBe(1)
  })
})

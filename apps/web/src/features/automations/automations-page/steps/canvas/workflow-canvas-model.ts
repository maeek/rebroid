import { workflowStepId, type AutomationStepForm } from '../../editor/builder-utils'
import { WORKFLOW_START_KEY } from '../shared/automation-step-selection'
import { nestedListsForStep, ROOT_STEP_LIST_ID } from '../tree/automation-step-tree'

/**
 * Lays the step tree out as a top-to-bottom flowchart. The YAML stays the source of truth: every node and edge is
 * derived from the steps, so the canvas never stores positions. Blocks fan out into their branches and meet again at
 * a junction; a ref step is a small node with a jump edge back to its target.
 */

const canvasSize = {
  stepWidth: 280,
  stepHeight: 100,
  refWidth: 220,
  refHeight: 44,
  addWidth: 160,
  addHeight: 40,
  startWidth: 280,
  startHeight: 84,
  junction: 12,
  gapX: 64,
  gapY: 96
} as const

/** Where a new step goes: a list in the step tree and the index it takes there. */
export type StepInsert = { listId: string; index: number }

/** How the workflow starts, as chips on the Start node. Manual runs are always possible and not listed. */
export type WorkflowStartChip = { kind: 'schedule' | 'webhook'; label: string; paused?: boolean }

type Box = { id: string; x: number; y: number; width: number; height: number }

export type CanvasNode =
  | (Box & { kind: 'step' | 'ref'; step: AutomationStepForm; listId: string; index: number })
  | (Box & { kind: 'start' | 'junction' })
  | (Box & { kind: 'add'; insert: StepInsert })

export type CanvasEdge = {
  id: string
  source: string
  target: string
  kind: 'flow' | 'repeat' | 'jump'
  label?: string
  insert?: StepInsert
  /** The ref step a jump edge draws. */
  refKey?: string
}

export type CanvasLayout = {
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  /** Ref steps whose target is not a step on the canvas. */
  brokenRefs: string[]
}

type Exit = { node: string; label?: string }

type Group = {
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  width: number
  height: number
  entry: string
  exits: Exit[]
}

const START_ID = WORKFLOW_START_KEY
const APPEND_ID = 'add:root:end'

const shift = (nodes: CanvasNode[], dx: number, dy: number) =>
  nodes.map(node => ({ ...node, x: node.x + dx, y: node.y + dy }))

const flowEdges = (from: Exit[], target: string, insert?: StepInsert): CanvasEdge[] =>
  from.map(exit => ({
    id: `flow:${exit.node}->${target}`,
    source: exit.node,
    target,
    kind: 'flow',
    ...(exit.label ? { label: exit.label } : {}),
    ...(insert ? { insert } : {})
  }))

const caseLabel = (value: unknown) => `= ${JSON.stringify(value) ?? 'unset'}`

const branchLabels = (step: AutomationStepForm): string[] => {
  if (step.kind === 'condition') return ['Then', 'Otherwise']
  if (step.kind === 'switch') return [...step.cases.map(item => caseLabel(item.value)), 'Otherwise']
  if (step.kind === 'repeat') return ['Each time']
  return []
}

/** Lays out one list below the exits that lead into it. */
const layoutList = (steps: AutomationStepForm[], listId: string, incoming: Exit[]): Group => {
  if (steps.length === 0) {
    const id = `add:${listId}`
    return {
      nodes: [
        {
          id,
          kind: 'add',
          insert: { listId, index: 0 },
          x: 0,
          y: 0,
          width: canvasSize.addWidth,
          height: canvasSize.addHeight
        }
      ],
      edges: flowEdges(incoming, id),
      width: canvasSize.addWidth,
      height: canvasSize.addHeight,
      entry: id,
      exits: [{ node: id }]
    }
  }

  const groups: Group[] = []
  const edges: CanvasEdge[] = []
  let exits = incoming
  for (const [index, step] of steps.entries()) {
    const group = layoutStep(step, listId, index)
    edges.push(...flowEdges(exits, group.entry, { listId, index }))
    groups.push(group)
    exits = group.exits
  }

  const width = Math.max(...groups.map(group => group.width))
  const nodes: CanvasNode[] = []
  let y = 0
  for (const group of groups) {
    nodes.push(...shift(group.nodes, (width - group.width) / 2, y))
    edges.push(...group.edges)
    y += group.height + canvasSize.gapY
  }
  return { nodes, edges, width, height: y - canvasSize.gapY, entry: groups[0].entry, exits }
}

const layoutStep = (step: AutomationStepForm, listId: string, index: number): Group => {
  const id = step.clientKey
  if (step.kind === 'action' || step.kind === 'ref') {
    const width = step.kind === 'ref' ? canvasSize.refWidth : canvasSize.stepWidth
    const height = step.kind === 'ref' ? canvasSize.refHeight : canvasSize.stepHeight
    return {
      nodes: [{ id, kind: step.kind === 'ref' ? 'ref' : 'step', step, listId, index, x: 0, y: 0, width, height }],
      edges: [],
      width,
      height,
      entry: id,
      exits: [{ node: id }]
    }
  }

  const labels = branchLabels(step)
  const branches = nestedListsForStep(step).map((branch, branchIndex) => ({
    ...branch,
    group: layoutList(branch.steps, branch.id, [{ node: id, label: labels[branchIndex] }])
  }))
  const branchesWidth =
    branches.reduce((total, branch) => total + branch.group.width, 0) + canvasSize.gapX * (branches.length - 1)
  const width = Math.max(canvasSize.stepWidth, branchesWidth)
  const branchTop = canvasSize.stepHeight + canvasSize.gapY
  const branchesHeight = Math.max(...branches.map(branch => branch.group.height))
  const junctionId = `join:${id}`
  const junctionTop = branchTop + branchesHeight + canvasSize.gapY

  const nodes: CanvasNode[] = [
    {
      id,
      kind: 'step',
      step,
      listId,
      index,
      x: (width - canvasSize.stepWidth) / 2,
      y: 0,
      width: canvasSize.stepWidth,
      height: canvasSize.stepHeight
    },
    {
      id: junctionId,
      kind: 'junction',
      x: (width - canvasSize.junction) / 2,
      y: junctionTop,
      width: canvasSize.junction,
      height: canvasSize.junction
    }
  ]
  const edges: CanvasEdge[] = []
  let x = (width - branchesWidth) / 2
  for (const branch of branches) {
    nodes.push(...shift(branch.group.nodes, x, branchTop))
    edges.push(...branch.group.edges)
    // Appending from the edge into the junction keeps the new step inside this branch.
    const append = branch.steps.length ? { listId: branch.id, index: branch.steps.length } : undefined
    edges.push(...flowEdges(branch.group.exits, junctionId, append))
    x += branch.group.width + canvasSize.gapX
  }
  if (step.kind === 'repeat') {
    edges.push({ id: `repeat:${id}`, source: junctionId, target: id, kind: 'repeat', label: 'Repeat' })
  }

  return {
    nodes,
    edges,
    width,
    height: junctionTop + canvasSize.junction,
    entry: id,
    exits: [{ node: junctionId }]
  }
}

export const layoutWorkflowCanvas = (steps: AutomationStepForm[]): CanvasLayout => {
  const body = layoutList(steps, ROOT_STEP_LIST_ID, [{ node: START_ID }])
  const width = Math.max(body.width, canvasSize.startWidth, canvasSize.addWidth)
  const top = canvasSize.startHeight + canvasSize.gapY
  const appendTop = top + body.height + canvasSize.gapY
  // There is no end node: the workflow ends after its last step, and the flow ends in a place to add the next one.
  const append: CanvasNode[] = steps.length
    ? [
        {
          id: APPEND_ID,
          kind: 'add',
          insert: { listId: ROOT_STEP_LIST_ID, index: steps.length },
          x: (width - canvasSize.addWidth) / 2,
          y: appendTop,
          width: canvasSize.addWidth,
          height: canvasSize.addHeight
        }
      ]
    : []
  const nodes: CanvasNode[] = [
    {
      id: START_ID,
      kind: 'start',
      x: (width - canvasSize.startWidth) / 2,
      y: 0,
      width: canvasSize.startWidth,
      height: canvasSize.startHeight
    },
    ...shift(body.nodes, (width - body.width) / 2, top),
    ...append
  ]
  const edges = [...body.edges, ...(append.length ? flowEdges(body.exits, APPEND_ID) : [])]

  const nodeBySavedId = new Map<string, string>()
  const collectIds = (list: AutomationStepForm[]) =>
    list.forEach((step, index) => {
      nodeBySavedId.set(workflowStepId(step, index), step.clientKey)
      nestedListsForStep(step).forEach(branch => collectIds(branch.steps))
    })
  collectIds(steps)

  const brokenRefs: string[] = []
  for (const node of nodes) {
    if (node.kind !== 'ref' || node.step.kind !== 'ref') continue
    const target = nodeBySavedId.get(node.step.target)
    if (!target || target === node.id) {
      brokenRefs.push(node.id)
      continue
    }
    edges.push({
      id: `jump:${node.id}`,
      source: node.id,
      target,
      kind: 'jump',
      label: `up to ${node.step.maxJumps}×`,
      refKey: node.id
    })
  }

  return { nodes, edges, brokenRefs }
}

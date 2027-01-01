import { workflowStepId } from '../../editor/builder-utils'
import { WORKFLOW_START_KEY } from '../shared/automation-step-selection'
import { movableLength, ROOT_STEP_LIST_ID } from '../tree/automation-step-tree'
import { actionOutcomeEntries, isOutcomeBranch, nestedListsForStep, outcomeListId } from '../tree/step-branches'
import type { AutomationActionStepForm, AutomationAlwaysStepForm, AutomationStepForm } from '../../editor/step-form'
import type { AutomationStepOutcomeAction } from '@rebroid/core/automation/definition'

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
  endWidth: 120,
  endHeight: 36,
  junction: 12,
  gapX: 64,
  gapY: 96,
  /** Between the frame of a block and what is in it. */
  framePadding: 24
} as const

/** Where a new step goes: a list in the step tree and the index it takes there. */
export type StepInsert = { listId: string; index: number }

/** How the workflow starts, as chips on the Start node. Manual runs are always possible and not listed. */
export type WorkflowStartChip = { kind: 'schedule' | 'webhook'; label: string; paused?: boolean }

type Box = { id: string; x: number; y: number; width: number; height: number }

export type CanvasNode =
  | (Box & { kind: 'step' | 'ref'; step: AutomationStepForm; listId: string; index: number })
  | (Box & { kind: 'start' | 'junction' })
  /** Drawn behind the steps of a block that runs them elsewhere, or at another time. */
  | (Box & { kind: 'frame'; stepKey: string; atEnd: boolean })
  | (Box & { kind: 'add'; insert: StepInsert })
  | (Box & { kind: 'end'; action: Exclude<AutomationStepOutcomeAction, 'continue'>; stepKey: string })

/** How the step before an outcome connection ended. */
export type CanvasOutcome = 'success' | 'failure' | 'timeout'

export type CanvasEdge = {
  id: string
  source: string
  target: string
  kind: 'flow' | 'repeat' | 'jump'
  label?: string
  insert?: StepInsert
  /** On a connection out of an action with outcomes: the ending it follows. */
  outcome?: CanvasOutcome
  /** The action whose outcome the connection follows. */
  outcomeStepKey?: string
  /** The ref step a jump edge draws. */
  refKey?: string
}

export type CanvasLayout = {
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  /** Ref steps whose target is not a step on the canvas. */
  brokenRefs: string[]
}

type Exit = { node: string; label?: string; outcome?: CanvasOutcome; outcomeStepKey?: string }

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
    ...(exit.outcome ? { outcome: exit.outcome, outcomeStepKey: exit.outcomeStepKey } : {}),
    ...(insert ? { insert } : {})
  }))

/** The words on connections, in the active language. */
export type CanvasLabels = {
  then: string
  otherwise: string
  eachTime: string
  /** In a For each, and in a block on machines. */
  forEach: string
  eachMachine: string
  repeat: string
  unset: string
  outcome: Record<CanvasOutcome, string>
  jumps: (count: number) => string
}

const englishCanvasLabels: CanvasLabels = {
  then: 'Then',
  otherwise: 'Otherwise',
  eachTime: 'Each time',
  forEach: 'For each entry',
  eachMachine: 'On each machine',
  repeat: 'Repeat',
  unset: 'unset',
  outcome: { success: 'Succeeded', failure: 'Failed', timeout: 'Timed out' },
  jumps: count => `up to ${count}×`
}

const caseLabel = (labels: CanvasLabels, value: unknown) => `= ${JSON.stringify(value) ?? labels.unset}`

const branchLabels = (labels: CanvasLabels, step: AutomationStepForm): string[] => {
  if (step.kind === 'condition') return [labels.then, labels.otherwise]
  if (step.kind === 'switch') return [...step.cases.map(item => caseLabel(labels, item.value)), labels.otherwise]
  if (step.kind === 'repeat') return [step.mode === 'forEach' ? labels.forEach : labels.eachTime]
  if (step.kind === 'machines') return [labels.eachMachine]
  return []
}

/** Lays out one list below the exits that lead into it. */
const layoutList = (labels: CanvasLabels, steps: AutomationStepForm[], listId: string, incoming: Exit[]): Group => {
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
    const group = layoutStep(labels, step, listId, index)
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

const outcomeEndings = { onSuccess: 'success', onFailure: 'failure', onTimeout: 'timeout' } as const

type OutcomeColumn = { group: Group | null; joins: boolean; append?: StepInsert; exit?: Exit }

const outcomeColumn = (
  labels: CanvasLabels,
  step: AutomationActionStepForm,
  key: keyof typeof outcomeEndings,
  outcome: NonNullable<AutomationActionStepForm['outcomes']>[keyof typeof outcomeEndings]
): OutcomeColumn => {
  const id = step.clientKey
  const ending = outcomeEndings[key]
  const exit: Exit = { node: id, label: labels.outcome[ending], outcome: ending, outcomeStepKey: id }
  if (outcome === undefined || outcome === 'continue') {
    // The success path joins directly; other endings pass a small node so their line stays apart.
    if (ending === 'success') return { group: null, joins: true, exit }
    const passId = `pass:${id}:${key}`
    return {
      group: {
        nodes: [
          {
            id: passId,
            kind: 'junction',
            x: (canvasSize.endWidth - canvasSize.junction) / 2,
            y: 0,
            width: canvasSize.junction,
            height: canvasSize.junction
          }
        ],
        edges: flowEdges([exit], passId),
        width: canvasSize.endWidth,
        height: canvasSize.junction,
        entry: passId,
        exits: [{ node: passId }]
      },
      joins: true
    }
  }
  if (isOutcomeBranch(outcome)) {
    const branchId = outcomeListId(id, key)
    return {
      group: layoutList(labels, outcome.steps, branchId, [exit]),
      joins: true,
      ...(outcome.steps.length ? { append: { listId: branchId, index: outcome.steps.length } } : {})
    }
  }
  const endId = `end:${id}:${key}`
  return {
    group: {
      nodes: [
        {
          id: endId,
          kind: 'end',
          action: outcome,
          stepKey: id,
          x: 0,
          y: 0,
          width: canvasSize.endWidth,
          height: canvasSize.endHeight
        }
      ],
      edges: flowEdges([exit], endId),
      width: canvasSize.endWidth,
      height: canvasSize.endHeight,
      entry: endId,
      exits: []
    },
    joins: false
  }
}

/**
 * An action with outcomes: the success path continues straight down, and each other outcome takes its own column to
 * the right. A branch rejoins the flow below the step; stop and fail end in a terminal node.
 */
const layoutActionOutcomes = (
  labels: CanvasLabels,
  step: AutomationActionStepForm,
  listId: string,
  index: number
): Group => {
  const id = step.clientKey
  const junctionId = `join:${id}`
  const entries = actionOutcomeEntries(step)
  const keys = entries.some(entry => entry.key === 'onSuccess')
    ? entries
    : [{ key: 'onSuccess' as const, outcome: undefined }, ...entries]
  const columns = keys.map(({ key, outcome }) => outcomeColumn(labels, step, key, outcome))
  const columnWidth = (column: OutcomeColumn) => column.group?.width ?? canvasSize.stepWidth
  const branchTop = canvasSize.stepHeight + canvasSize.gapY
  const branchesHeight = Math.max(0, ...columns.map(column => column.group?.height ?? 0))
  const joins = columns.some(column => column.joins)
  const junctionTop = branchTop + branchesHeight + canvasSize.gapY
  const successWidth = columnWidth(columns[0])
  const width =
    columns.reduce((total, column) => total + columnWidth(column), 0) + canvasSize.gapX * (columns.length - 1)
  const nodes: CanvasNode[] = [
    {
      id,
      kind: 'step',
      step,
      listId,
      index,
      x: (successWidth - canvasSize.stepWidth) / 2,
      y: 0,
      width: canvasSize.stepWidth,
      height: canvasSize.stepHeight
    }
  ]
  if (joins) {
    nodes.push({
      id: junctionId,
      kind: 'junction',
      x: (successWidth - canvasSize.junction) / 2,
      y: junctionTop,
      width: canvasSize.junction,
      height: canvasSize.junction
    })
  }
  const edges: CanvasEdge[] = []
  let x = 0
  for (const column of columns) {
    if (column.group) {
      nodes.push(...shift(column.group.nodes, x, branchTop))
      edges.push(...column.group.edges)
      if (column.joins) edges.push(...flowEdges(column.group.exits, junctionId, column.append))
    } else if (column.exit) {
      edges.push(...flowEdges([column.exit], junctionId))
    }
    x += columnWidth(column) + canvasSize.gapX
  }

  return {
    nodes,
    edges,
    width,
    height: joins ? junctionTop + canvasSize.junction : branchTop + branchesHeight,
    entry: id,
    exits: joins ? [{ node: junctionId }] : []
  }
}

/** Puts a frame around the block, so that its steps read as done elsewhere or at another time. */
const framed = (group: Group, stepKey: string, atEnd: boolean): Group => {
  const { framePadding } = canvasSize
  const width = group.width + 2 * framePadding
  const height = group.height + 2 * framePadding
  return {
    ...group,
    nodes: [
      { id: `frame:${stepKey}`, kind: 'frame', stepKey, atEnd, x: 0, y: 0, width, height },
      ...shift(group.nodes, framePadding, framePadding)
    ],
    width,
    height
  }
}

/** The steps that always run at the end: a list of their own, which ends in the place to add the next one. */
const layoutEnd = (labels: CanvasLabels, step: AutomationAlwaysStepForm, listId: string, index: number): Group => {
  const id = step.clientKey
  const [inside] = nestedListsForStep(step)
  const body = layoutList(labels, inside.steps, inside.id, [{ node: id }])
  const width = Math.max(canvasSize.stepWidth, body.width)
  const bodyTop = canvasSize.stepHeight + canvasSize.gapY
  const appendId = `add:${inside.id}:end`
  const appends = inside.steps.length > 0
  const appendTop = bodyTop + body.height + canvasSize.gapY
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
    ...shift(body.nodes, (width - body.width) / 2, bodyTop)
  ]
  if (appends)
    nodes.push({
      id: appendId,
      kind: 'add',
      insert: { listId: inside.id, index: inside.steps.length },
      x: (width - canvasSize.addWidth) / 2,
      y: appendTop,
      width: canvasSize.addWidth,
      height: canvasSize.addHeight
    })
  const group: Group = {
    nodes,
    edges: [...body.edges, ...(appends ? flowEdges(body.exits, appendId) : [])],
    width,
    height: appends ? appendTop + canvasSize.addHeight : bodyTop + body.height,
    entry: id,
    exits: appends ? [{ node: appendId }] : body.exits
  }
  return framed(group, id, true)
}

const layoutStep = (labels: CanvasLabels, step: AutomationStepForm, listId: string, index: number): Group => {
  const id = step.clientKey
  if (step.kind === 'always') return layoutEnd(labels, step, listId, index)
  if (step.kind === 'action' && step.outcomes && Object.keys(step.outcomes).length > 0) {
    return layoutActionOutcomes(labels, step, listId, index)
  }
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

  const branchNames = branchLabels(labels, step)
  const branches = nestedListsForStep(step).map((branch, branchIndex) => ({
    ...branch,
    group: layoutList(labels, branch.steps, branch.id, [{ node: id, label: branchNames[branchIndex] }])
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
    const endsItself = branch.steps.at(-1)?.kind === 'always'
    const append = branch.steps.length && !endsItself ? { listId: branch.id, index: branch.steps.length } : undefined
    edges.push(...flowEdges(branch.group.exits, junctionId, append))
    x += branch.group.width + canvasSize.gapX
  }
  if (step.kind === 'repeat') {
    edges.push({ id: `repeat:${id}`, source: junctionId, target: id, kind: 'repeat', label: labels.repeat })
  }

  const group: Group = {
    nodes,
    edges,
    width,
    height: junctionTop + canvasSize.junction,
    entry: id,
    exits: [{ node: junctionId }]
  }
  return step.kind === 'machines' ? framed(group, id, false) : group
}

export const layoutWorkflowCanvas = (
  steps: AutomationStepForm[],
  labels: CanvasLabels = englishCanvasLabels
): CanvasLayout => {
  const length = movableLength(steps)
  const last = steps[length]
  const body = layoutList(labels, steps.slice(0, length), ROOT_STEP_LIST_ID, [{ node: START_ID }])
  const end = last?.kind === 'always' ? layoutEnd(labels, last, ROOT_STEP_LIST_ID, length) : null
  const width = Math.max(body.width, end?.width ?? 0, canvasSize.startWidth, canvasSize.addWidth)
  const top = canvasSize.startHeight + canvasSize.gapY
  const appendTop = top + body.height + canvasSize.gapY
  const endTop = (length > 0 ? appendTop + canvasSize.addHeight : top + body.height) + canvasSize.gapY
  // There is no end node: the workflow ends after its last step, and the flow ends in a place to add the next one.
  const append: CanvasNode[] = length
    ? [
        {
          id: APPEND_ID,
          kind: 'add',
          insert: { listId: ROOT_STEP_LIST_ID, index: length },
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
    ...append,
    ...(end ? shift(end.nodes, (width - end.width) / 2, endTop) : [])
  ]
  const edges = [
    ...body.edges,
    ...(append.length ? flowEdges(body.exits, APPEND_ID) : []),
    ...(end ? [...flowEdges(append.length ? [{ node: APPEND_ID }] : body.exits, end.entry), ...end.edges] : [])
  ]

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
      label: labels.jumps(node.step.maxJumps),
      refKey: node.id
    })
  }

  return { nodes, edges, brokenRefs }
}

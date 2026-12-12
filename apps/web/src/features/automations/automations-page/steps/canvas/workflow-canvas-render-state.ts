import { useState, useSyncExternalStore } from 'react'
import { Position, type Edge, type Node, type NodeHandle } from '@xyflow/react'
import type { CanvasEdge, CanvasNode, WorkflowStartChip } from './workflow-canvas-model'
import type { AutomationStepForm } from '../../editor/builder-utils'

/**
 * Keeping the canvas fast: xyflow re-renders a node or edge only when it receives a new object for it, and draws only
 * what is on screen. So the canvas hands each node everything it shows in its data, reuses the previous object when
 * nothing in it changed, and declares connection points up front so edges to nodes never drawn still have ends.
 */

/** What a node shows; the node re-renders only when this changes. */
type CanvasNodeData = {
  node: CanvasNode
  /** The sides a connection is drawn to or from. */
  occupied: string[]
  selected: boolean
  /** Step and ref nodes: the step's title, a broken reference, and whether it can move down its list. */
  title: string
  broken: boolean
  canMoveDown: boolean
  /** Add nodes: where an inserted step lands, for example "before Wait". */
  insertLabel: string
  /** The Start node: its schedules and webhooks. */
  startChips: WorkflowStartChip[]
}

export type CanvasFlowNode = Node<CanvasNodeData, CanvasNode['kind']>

/** `active` edges lead into or out of the selected step; `animate` lets them show their direction with motion. */
type CanvasEdgeData = { edge: CanvasEdge; active: boolean; animate: boolean; insertLabel: string }

export type CanvasFlowEdge = Edge<CanvasEdgeData, 'canvas'>

const handleSize = 9

/** The four connection points, matching where the CSS draws them: centred on each side, straddling the border. */
export const sideHandles = (width: number, height: number): NodeHandle[] => {
  const half = handleSize / 2
  const point = (id: string, position: Position, x: number, y: number): NodeHandle => ({
    id,
    type: 'source',
    position,
    x,
    y,
    width: handleSize,
    height: handleSize
  })
  return [
    point('top', Position.Top, width / 2 - half, -half),
    point('right', Position.Right, width - half, height / 2 - half),
    point('bottom', Position.Bottom, width / 2 - half, height - half),
    point('left', Position.Left, -half, height / 2 - half)
  ]
}

const sameInsert = (a?: { listId: string; index: number }, b?: { listId: string; index: number }) =>
  a === b || (a !== undefined && b !== undefined && a.listId === b.listId && a.index === b.index)

const stepOf = (node: CanvasNode): AutomationStepForm | undefined =>
  node.kind === 'step' || node.kind === 'ref' ? node.step : undefined

const placeOf = (node: CanvasNode) =>
  node.kind === 'step' || node.kind === 'ref' ? `${node.listId}:${node.index}` : undefined

const sameCanvasNode = (a: CanvasNode, b: CanvasNode) =>
  a.kind === b.kind &&
  a.x === b.x &&
  a.y === b.y &&
  a.width === b.width &&
  a.height === b.height &&
  // Edits replace only the steps they touch, so an untouched step keeps its object.
  stepOf(a) === stepOf(b) &&
  placeOf(a) === placeOf(b) &&
  sameInsert(a.kind === 'add' ? a.insert : undefined, b.kind === 'add' ? b.insert : undefined)

export const sameFlowNode = (a: CanvasFlowNode, b: CanvasFlowNode) =>
  a.type === b.type &&
  a.className === b.className &&
  a.connectable === b.connectable &&
  a.data.selected === b.data.selected &&
  a.data.title === b.data.title &&
  a.data.broken === b.data.broken &&
  a.data.canMoveDown === b.data.canMoveDown &&
  a.data.insertLabel === b.data.insertLabel &&
  a.data.startChips === b.data.startChips &&
  a.data.occupied.join() === b.data.occupied.join() &&
  sameCanvasNode(a.data.node, b.data.node)

export const sameFlowEdge = (a: CanvasFlowEdge, b: CanvasFlowEdge) => {
  if (a.source !== b.source || a.target !== b.target || a.className !== b.className || !a.data || !b.data) return false
  const [edgeA, edgeB] = [a.data.edge, b.data.edge]
  return (
    a.sourceHandle === b.sourceHandle &&
    a.targetHandle === b.targetHandle &&
    a.data.active === b.data.active &&
    a.data.animate === b.data.animate &&
    a.data.insertLabel === b.data.insertLabel &&
    edgeA.kind === edgeB.kind &&
    edgeA.label === edgeB.label &&
    edgeA.refKey === edgeB.refKey &&
    sameInsert(edgeA.insert, edgeB.insert)
  )
}

/** The next list, with each item replaced by its previous object when `same` says nothing changed. */
export const reuseUnchanged = <T extends { id: string }>(
  previous: readonly T[],
  next: readonly T[],
  same: (before: T, after: T) => boolean
): T[] => {
  const byId = new Map(previous.map(item => [item.id, item]))
  let changed = previous.length !== next.length
  const items = next.map((item, index) => {
    const before = byId.get(item.id)
    const kept = before && same(before, item) ? before : item
    if (kept !== previous[index]) changed = true
    return kept
  })
  // An unchanged list keeps its identity too, so xyflow skips the update entirely.
  return changed ? items : (previous as T[])
}

/** `reuseUnchanged` across renders: the previous result is kept as state and updated while rendering. */
export const useReusedItems = <T extends { id: string }>(next: T[], same: (before: T, after: T) => boolean): T[] => {
  const [state, setState] = useState({ next, items: next })
  if (state.next === next) return state.items
  const items = reuseUnchanged(state.items, next, same)
  setState({ next, items })
  return items
}

/** The insert point a step dragged from the library would land on, read only by the spots that care. */
export type DropTargetStore = {
  get: () => string | null
  set: (key: string | null) => void
  subscribe: (listener: () => void) => () => void
}

export const createDropTargetStore = (): DropTargetStore => {
  let current: string | null = null
  const listeners = new Set<() => void>()
  return {
    get: () => current,
    set: key => {
      if (key === current) return
      current = key
      for (const listener of listeners) listener()
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

/** True while a dragged step would land on this spot; only the spots entering or leaving that state re-render. */
export const useIsDropTarget = (store: DropTargetStore, key: string) =>
  useSyncExternalStore(
    store.subscribe,
    () => store.get() === key,
    () => false
  )

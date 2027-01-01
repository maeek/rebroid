import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Position, type Edge, type Node, type NodeHandle } from '@xyflow/react'
import { samePlace, type ListPlace } from '../tree/list-places'
import type { CanvasEdge, CanvasNode, WorkflowStartChip } from './workflow-canvas-model'
import type { AutomationStepForm, AutomationStepOutcomeForm } from '../../editor/step-form'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'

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
  /** Step and ref nodes: the step's title, what is wrong with it, and whether it can move down its list. */
  title: string
  /** What people can read of the step's problems. Empty while it has none to warn about. */
  warning: string
  /** The values that the step still needs, in words. */
  toFillIn: string
  /** What the step can do that nobody can undo. */
  losesData: boolean
  command?: WorkflowCommand
  canMoveDown: boolean
  /** Add nodes: where an inserted step lands, for example "before Wait". */
  insertLabel: string
  /** Add nodes: what fits there. */
  place?: ListPlace
  /** The Start node: its schedules and webhooks. */
  startChips: WorkflowStartChip[]
}

export type CanvasFlowNode = Node<CanvasNodeData, CanvasNode['kind']>

/** `active` edges lead into or out of the selected step; `animate` lets them show their direction with motion. */
type CanvasEdgeData = {
  edge: CanvasEdge
  active: boolean
  animate: boolean
  insertLabel: string
  place?: ListPlace
  /** On an outcome connection: what the outcome is set to now. */
  outcomeValue?: AutomationStepOutcomeForm
}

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
  sameInsert(a.kind === 'add' ? a.insert : undefined, b.kind === 'add' ? b.insert : undefined) &&
  (a.kind === 'end' && b.kind === 'end' ? a.action === b.action : true) &&
  (a.kind === 'frame' && b.kind === 'frame' ? a.atEnd === b.atEnd : true)

export const sameFlowNode = (a: CanvasFlowNode, b: CanvasFlowNode) =>
  a.type === b.type &&
  a.className === b.className &&
  a.connectable === b.connectable &&
  a.data.selected === b.data.selected &&
  a.data.title === b.data.title &&
  a.data.warning === b.data.warning &&
  a.data.toFillIn === b.data.toFillIn &&
  a.data.losesData === b.data.losesData &&
  a.data.command === b.data.command &&
  samePlace(a.data.place, b.data.place) &&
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
    samePlace(a.data.place, b.data.place) &&
    edgeA.kind === edgeB.kind &&
    edgeA.label === edgeB.label &&
    edgeA.outcome === edgeB.outcome &&
    a.data.outcomeValue === b.data.outcomeValue &&
    edgeA.refKey === edgeB.refKey &&
    sameInsert(edgeA.insert, edgeB.insert)
  )
}

/** The next list, with each item replaced by its previous object when `same` says nothing changed. */
const reuseUnchanged = <T extends { id: string }>(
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

const layoutMotionMs = 220
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3

type Point = { x: number; y: number }

/**
 * Moves nodes to new layout positions over a short glide instead of jumping, and marks nodes that just appeared so
 * they can fade in. Edges follow because they are drawn from the node positions this returns. A layout change during
 * a glide starts the next one from where the nodes are on screen, so quick edits never jump back.
 */
export const useAnimatedPositions = <T extends { id: string; position: Point; className?: string }>(
  nodes: T[],
  enabled: boolean,
  enteringClassName?: string
): T[] => {
  const shown = useRef(new Map<string, Point>())
  const [frame, setFrame] = useState<{ source: T[]; nodes: T[] } | null>(null)

  useLayoutEffect(() => {
    const record = (items: T[]) => {
      shown.current = new Map(items.map(node => [node.id, node.position]))
    }
    const from = shown.current
    const first = from.size === 0
    const moving = nodes.some(node => {
      const before = from.get(node.id)
      return before !== undefined && (before.x !== node.position.x || before.y !== node.position.y)
    })
    const entering = first ? new Set<string>() : new Set(nodes.filter(node => !from.has(node.id)).map(node => node.id))
    if (!enabled || (!moving && entering.size === 0)) {
      record(nodes)
      setFrame(null)
      return
    }
    const at = (progress: number) =>
      nodes.map(node => {
        const before = from.get(node.id)
        const className =
          entering.has(node.id) && enteringClassName
            ? [node.className, enteringClassName].filter(Boolean).join(' ')
            : node.className
        if (!before || progress >= 1) return className === node.className ? node : { ...node, className }
        const eased = easeOutCubic(progress)
        return {
          ...node,
          className,
          position: {
            x: before.x + (node.position.x - before.x) * eased,
            y: before.y + (node.position.y - before.y) * eased
          }
        }
      })
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / layoutMotionMs)
      const items = at(progress)
      record(items)
      if (progress < 1) {
        setFrame({ source: nodes, nodes: items })
        raf = requestAnimationFrame(tick)
      } else {
        setFrame(null)
      }
    }
    // The first frame paints from the old positions, before the browser shows the new layout.
    const initial = at(0)
    record(initial)
    setFrame({ source: nodes, nodes: initial })
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [enabled, enteringClassName, nodes])

  return frame && frame.source === nodes ? frame.nodes : nodes
}

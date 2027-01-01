'use client'

import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type RefObject
} from 'react'
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  MarkerType,
  ReactFlow,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type ReactFlowInstance
} from '@xyflow/react'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { defaultRefStep } from '../../editor/builder-utils'
import { canLoseData } from '../../editor/problems/use-data-loss'
import { STEP_DRAG_TYPE } from '../catalog/step-groups'
import { useMediaQuery } from '../inspector/use-media-query'
import { cloneAutomationStep, readAutomationStepFromClipboard } from '../shared/automation-step-clipboard'
import { withUniqueStepId } from '../shared/automation-step-create'
import { useStepText } from '../shared/automation-step-utils'
import { StepPlaceProvider } from '../shared/step-place-provider'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { isWarning, WorkflowProblemsContext } from '../shared/workflow-problems-context'
import {
  formJumpTargets,
  movableLength,
  ROOT_STEP_LIST_ID,
  stepListById,
  visitSteps
} from '../tree/automation-step-tree'
import { outcomeListId } from '../tree/step-branches'
import {
  CanvasActionsContext,
  CanvasCommandsContext,
  type CanvasActions,
  type CanvasHandlers
} from './workflow-canvas-actions'
import { StepPickerDialog } from './workflow-canvas-add-step'
import { withElseIf, withNewSwitchCase, withOutcome } from './workflow-canvas-branches'
import { edgeIsActive, edgeTypes, handlesFor } from './workflow-canvas-edges'
import {
  layoutWorkflowCanvas,
  type CanvasEdge,
  type CanvasLabels,
  type StepInsert,
  type WorkflowStartChip
} from './workflow-canvas-model'
import { nodeTypes } from './workflow-canvas-nodes'
import { outcomeKeys } from './workflow-canvas-outcome-label'
import {
  createDropTargetStore,
  sameFlowEdge,
  sameFlowNode,
  sideHandles,
  useAnimatedPositions,
  useReusedItems,
  type CanvasFlowEdge,
  type CanvasFlowNode
} from './workflow-canvas-render-state'
import { ZoomControls } from './workflow-canvas-zoom-controls'
import styles from './workflow-canvas.module.css'
import type { AutomationStepForm } from '../../editor/step-form'
import type { ListPlace } from '../tree/list-places'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import '@xyflow/react/dist/base.css'

/** Pixels the floating panels cover on each side of the canvas, measured from its edges. */
export type CanvasInsets = {
  top: number
  right: number
  bottom: number
  left: number
  /** Where controls on the canvas start: past the app sidebar, but not past panels that end higher up. */
  controlsLeft: number
}

export type WorkflowCanvasHandle = {
  /** Fits the whole drawing into the space the panels leave. */
  fit: () => void
  /** Measures the panels again and pans only as far as needed to keep the selected step out from under them. */
  relayout: () => void
}

const edgeGap = 16

/** How far to pan so a box lies inside the free span, or 0. A box wider than the span lines up with its start. */
const panInto = (start: number, size: number, freeStart: number, freeEnd: number) => {
  if (start < freeStart || size > freeEnd - freeStart) return freeStart - start
  if (start + size > freeEnd) return freeEnd - (start + size)
  return 0
}

/** A spot a step can be inserted at, in flow coordinates: on a connection or an Add step placeholder. */
type InsertPoint = { key: string; insert: StepInsert; x: number; y: number }

const noStartChips: WorkflowStartChip[] = []

const fitPadding = (insets: CanvasInsets | null) =>
  insets
    ? {
        top: `${insets.top}px` as const,
        right: `${insets.right}px` as const,
        bottom: `${insets.bottom}px` as const,
        left: `${insets.left}px` as const
      }
    : 0.12

/**
 * The visual workflow editor: the step tree drawn as a flowchart. Connections and placeholders insert steps; dragging
 * from a step's connection point to empty canvas adds the next step, and to an earlier step adds a `type: ref` step
 * that loops back to it. Steps dragged from the library land on the nearest connection.
 */
export function WorkflowCanvas({
  steps: rootSteps,
  commands,
  commandByUses,
  selectedStepKey,
  places,
  startChips,
  onSelectStep,
  onStepChange,
  onDeleteStep,
  onMoveStep,
  onInsertStep,
  onInsertChoice,
  getInsets,
  canvasRef
}: {
  steps: AutomationStepForm[]
  commands: WorkflowCommand[]
  commandByUses: ReadonlyMap<string, WorkflowCommand>
  selectedStepKey: string | null
  /** What each list of steps allows, by its ID. */
  places: ReadonlyMap<string, ListPlace>
  startChips: WorkflowStartChip[]
  onSelectStep: (clientKey: string | null) => void
  onStepChange: (listId: string, index: number, step: AutomationStepForm) => void
  onDeleteStep: (stepId: string) => void
  onMoveStep: (listId: string, stepId: string, offset: -1 | 1) => void
  /** Inserts a step and selects it. */
  onInsertStep: (insert: StepInsert, step: AutomationStepForm) => void
  /** Builds the step a library or picker choice names, then inserts and selects it. */
  onInsertChoice: (insert: StepInsert, choice: string) => void
  /** What the floating panels cover; null when nothing floats over the canvas. */
  getInsets?: () => CanvasInsets | null
  /** Lets the panels refit or relayout the drawing after they open, close or resize. */
  canvasRef?: RefObject<WorkflowCanvasHandle | null>
}) {
  const stepText = useStepText()
  const { t } = stepText
  const failureText = useFailureText()
  const canvasLabels = useMemo<CanvasLabels>(
    () => ({
      then: t('branches.then'),
      otherwise: t('branches.otherwise'),
      eachTime: t('branches.eachTime'),
      forEach: t('branches.forEach'),
      eachMachine: t('branches.eachMachine'),
      repeat: t('branches.repeat'),
      unset: t('summary.unsetValue'),
      outcome: {
        success: t('branches.outcome.success'),
        failure: t('branches.outcome.failure'),
        timeout: t('branches.outcome.timeout')
      },
      jumps: count => t('branches.jumps', { count })
    }),
    [t]
  )
  const layout = useMemo(() => layoutWorkflowCanvas(rootSteps, canvasLabels), [canvasLabels, rootSteps])
  const flow = useRef<ReactFlowInstance<CanvasFlowNode, CanvasFlowEdge> | null>(null)
  // Hidden until the first fit, so the drawing never shows at its unfitted position.
  const [fitted, setFitted] = useState(false)
  const [insets, setInsets] = useState<CanvasInsets | null>(null)
  const [dropTarget] = useState(createDropTargetStore)
  // While a connection is dragged, every step shows its free points as places to land.
  const [connecting, setConnecting] = useState(false)
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)') !== false
  const [pendingInsert, setPendingInsert] = useState<StepInsert | null>(null)
  // A failure path started by dragging from a step's side: removed again if no step is added to it.
  const pendingOutcome = useRef<{ stepKey: string; added: boolean } | null>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const fit = useCallback(
    (duration = 200) => {
      const measured = getInsets?.() ?? null
      setInsets(measured)
      const instance = flow.current
      if (!instance) return
      // Steps off screen are never drawn, so never measured: fit by their declared sizes, or only the drawn ones count.
      void instance
        .fitView({ duration, maxZoom: 1, padding: fitPadding(measured), includeHiddenNodes: true })
        .then(() => {
          // A drawing too tall to fit is centred at the smallest zoom: show its start below the toolbar instead.
          const drawingTop = Math.min(...layout.nodes.map(node => node.y))
          if (!Number.isFinite(drawingTop)) return
          const { x, y, zoom } = instance.getViewport()
          const offset = (measured?.top ?? edgeGap) - (drawingTop * zoom + y)
          if (offset > 0) void instance.setViewport({ x, y: y + offset, zoom }, { duration: duration && 150 })
        })
    },
    [getInsets, layout]
  )
  const relayout = useCallback(() => {
    const measured = getInsets?.() ?? null
    setInsets(measured)
    const instance = flow.current
    const wrapper = wrapperRef.current
    const node = selectedStepKey ? layout.nodes.find(item => item.id === selectedStepKey) : undefined
    if (!instance || !wrapper || !node) return
    const { x, y, zoom } = instance.getViewport()
    const free = measured ?? { top: edgeGap, right: edgeGap, bottom: edgeGap, left: edgeGap }
    const dx = panInto(node.x * zoom + x, node.width * zoom, free.left, wrapper.clientWidth - free.right)
    const dy = panInto(node.y * zoom + y, node.height * zoom, free.top, wrapper.clientHeight - free.bottom)
    if (dx || dy) void instance.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: 200 })
  }, [getInsets, layout, selectedStepKey])
  useEffect(() => {
    if (canvasRef) canvasRef.current = { fit: () => fit(), relayout }
  }, [canvasRef, fit, relayout])
  // Selecting a step opens the inspector over the canvas: keep the step in view beside it.
  useEffect(() => {
    if (!fitted) return
    const frame = requestAnimationFrame(relayout)
    return () => cancelAnimationFrame(frame)
    // Only a new selection pans; edits to the selected step keep the view still.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStepKey, fitted])
  const nodeById = useMemo(() => new Map(layout.nodes.map(node => [node.id, node])), [layout])
  const jumpTargets = useMemo(() => formJumpTargets(rootSteps), [rootSteps])
  const savedIds = useMemo(() => {
    const ids = new Map<string, string>()
    visitSteps(rootSteps, (step, id) => {
      ids.set(step.clientKey, id)
    })
    return ids
  }, [rootSteps])

  /** Every spot a dragged step could land: the middle of each connection that inserts, and each placeholder. */
  const insertPoints = useMemo<InsertPoint[]>(() => {
    const points: InsertPoint[] = []
    for (const edge of layout.edges) {
      const source = nodeById.get(edge.source)
      const target = nodeById.get(edge.target)
      if (!edge.insert || !source || !target) continue
      points.push({
        key: edge.id,
        insert: edge.insert,
        x: target.x + target.width / 2,
        y: (source.y + source.height + target.y) / 2
      })
    }
    for (const node of layout.nodes) {
      if (node.kind === 'add')
        points.push({ key: node.id, insert: node.insert, x: node.x + node.width / 2, y: node.y + node.height / 2 })
    }
    return points
  }, [layout, nodeById])

  const nearestInsert = useCallback(
    (clientX: number, clientY: number) => {
      const position = flow.current?.screenToFlowPosition({ x: clientX, y: clientY })
      if (!position) return null
      let best: InsertPoint | null = null
      let bestDistance = Infinity
      for (const point of insertPoints) {
        const distance = Math.hypot(point.x - position.x, point.y - position.y)
        if (distance < bestDistance) {
          best = point
          bestDistance = distance
        }
      }
      return best
    },
    [insertPoints]
  )

  const insertLabel = useCallback(
    (insert: StepInsert) => {
      const before = stepListById(rootSteps, insert.listId)?.[insert.index]
      if (before) {
        const step = stepText.title(before, before.kind === 'action' ? commandByUses.get(before.uses) : undefined)
        return t('insertPosition.before', { step })
      }
      return insert.listId === ROOT_STEP_LIST_ID ? t('insertPosition.end') : t('insertPosition.branchEnd')
    },
    [commandByUses, rootSteps, stepText, t]
  )

  const pasteAt = useCallback(
    (insert: StepInsert) => {
      readAutomationStepFromClipboard(rootSteps)
        .then(step => {
          if (!step) {
            toast({ title: t('clipboard.notABlock'), variant: 'danger' })
            return
          }
          onInsertStep(insert, step)
          toast({ title: t('clipboard.pasted') })
        })
        .catch((error: unknown) => failureText.toast(t('clipboard.pasteFailed'), error))
    },
    [failureText, onInsertStep, rootSteps, t]
  )

  const handlers: CanvasHandlers = {
    selectStep: onSelectStep,
    moveStep: (node, offset) => onMoveStep(node.listId, node.id, offset),
    deleteStep: node => onDeleteStep(node.id),
    changeStep: (node, step) => onStepChange(node.listId, node.index, step),
    duplicate: node =>
      onInsertStep({ listId: node.listId, index: node.index + 1 }, cloneAutomationStep(node.step, rootSteps)),
    addLoopAfter: node => {
      const target = savedIds.get(node.id)
      if (!target) return
      onInsertStep({ listId: node.listId, index: node.index + 1 }, withUniqueStepId(defaultRefStep(target), rootSteps))
    },
    addBranch: node => {
      const { step } = node
      if (step.kind === 'switch') {
        onStepChange(node.listId, node.index, withNewSwitchCase(step))
        onSelectStep(node.id)
      } else if (step.kind === 'condition') {
        const { step: next, added } = withElseIf(step, rootSteps)
        onStepChange(node.listId, node.index, next)
        onSelectStep(added.clientKey)
      }
    },
    setOutcome: (stepKey, key, outcome) => {
      const node = nodeById.get(stepKey)
      if (node?.kind !== 'step' || node.step.kind !== 'action') return
      onStepChange(node.listId, node.index, withOutcome(node.step, key, outcome))
      onSelectStep(node.id)
    },
    insertChoice: onInsertChoice,
    pasteAt
  }
  const latestHandlers = useRef(handlers)
  useLayoutEffect(() => {
    latestHandlers.current = handlers
  })
  const actions = useMemo<CanvasActions>(
    () => ({
      selectStep: key => latestHandlers.current.selectStep(key),
      moveStep: (node, offset) => latestHandlers.current.moveStep(node, offset),
      deleteStep: node => latestHandlers.current.deleteStep(node),
      changeStep: (node, step) => latestHandlers.current.changeStep(node, step),
      duplicate: node => latestHandlers.current.duplicate(node),
      addLoopAfter: node => latestHandlers.current.addLoopAfter(node),
      addBranch: node => latestHandlers.current.addBranch(node),
      setOutcome: (stepKey, key, outcome) => latestHandlers.current.setOutcome(stepKey, key, outcome),
      insertChoice: (insert, choice) => latestHandlers.current.insertChoice(insert, choice),
      pasteAt: insert => latestHandlers.current.pasteAt(insert),
      dropTarget
    }),
    [dropTarget]
  )

  /** A ref placed after a step may go back to that step, or anywhere the step itself could; a ref is retargeted. */
  const allowedTargets = useCallback(
    (sourceKey: string) => {
      const source = nodeById.get(sourceKey)
      if (!source || (source.kind !== 'step' && source.kind !== 'ref')) return new Set<string>()
      const keys = new Set((jumpTargets.get(sourceKey) ?? []).map(target => target.step.clientKey))
      if (source.kind === 'step') keys.add(sourceKey)
      return keys
    },
    [jumpTargets, nodeById]
  )

  const isValidConnection = useCallback(
    (connection: Connection | Edge) => allowedTargets(connection.source).has(connection.target),
    [allowedTargets]
  )

  const connect = useCallback(
    (connection: Connection) => {
      if (!isValidConnection(connection)) return
      const source = nodeById.get(connection.source)
      const target = savedIds.get(connection.target)
      if (!source || !target || (source.kind !== 'step' && source.kind !== 'ref')) return
      if (source.step.kind === 'ref') {
        onStepChange(source.listId, source.index, { ...source.step, target })
        onSelectStep(source.id)
        return
      }
      onInsertStep(
        { listId: source.listId, index: source.index + 1 },
        withUniqueStepId(defaultRefStep(target), rootSteps)
      )
    },
    [isValidConnection, nodeById, onInsertStep, onSelectStep, onStepChange, rootSteps, savedIds]
  )

  /** A connection dropped on empty canvas adds a step: before the step for its top point, after it otherwise. */
  const connectEnd = useCallback(
    (_event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      setConnecting(false)
      if (state.isValid || state.toNode || !state.fromNode) return
      const from = nodeById.get(state.fromNode.id)
      if (from?.kind === 'start') {
        setPendingInsert({ listId: ROOT_STEP_LIST_ID, index: 0 })
        return
      }
      if (from?.kind !== 'step' && from?.kind !== 'ref') return
      const side = state.fromHandle?.id === 'left' || state.fromHandle?.id === 'right'
      // Dragging sideways from an action starts the path it takes when it fails.
      if (side && from.step.kind === 'action' && from.step.outcomes?.onFailure === undefined) {
        actions.setOutcome(from.id, 'onFailure', { steps: [] })
        pendingOutcome.current = { stepKey: from.id, added: false }
        setPendingInsert({ listId: outcomeListId(from.id, 'onFailure'), index: 0 })
        return
      }
      const before = state.fromHandle?.id === 'top'
      setPendingInsert({ listId: from.listId, index: before ? from.index : from.index + 1 })
    },
    [actions, nodeById]
  )

  const dragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(STEP_DRAG_TYPE)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    dropTarget.set(nearestInsert(event.clientX, event.clientY)?.key ?? null)
  }

  const drop = (event: DragEvent) => {
    const choice = event.dataTransfer.getData(STEP_DRAG_TYPE)
    dropTarget.set(null)
    if (!choice) return
    event.preventDefault()
    const point = nearestInsert(event.clientX, event.clientY)
    if (point) onInsertChoice(point.insert, choice)
  }

  const outcomeValueOf = useCallback(
    (edge: CanvasEdge) => {
      if (!edge.outcome || !edge.outcomeStepKey) return undefined
      const node = nodeById.get(edge.outcomeStepKey)
      return node?.kind === 'step' && node.step.kind === 'action'
        ? node.step.outcomes?.[outcomeKeys[edge.outcome]]
        : undefined
    },
    [nodeById]
  )

  const occupiedSides = useMemo(() => {
    const used = new Map<string, string[]>()
    const add = (nodeId: string, side: string) => used.set(nodeId, [...(used.get(nodeId) ?? []), side])
    for (const edge of layout.edges) {
      add(edge.source, handlesFor(edge).sourceHandle)
      add(edge.target, handlesFor(edge).targetHandle)
    }
    return used
  }, [layout])

  const workflowType = useContext(WorkflowMachineTypeContext)
  const { byStep, tried } = useContext(WorkflowProblemsContext)
  const warningOf = useCallback(
    (stepKey: string) =>
      (byStep.get(stepKey) ?? [])
        .filter(problem => isWarning(problem, tried))
        .map(({ text }) => text)
        .join(' '),
    [byStep, tried]
  )
  const toFillIn = useCallback(
    (stepKey: string) =>
      (byStep.get(stepKey) ?? [])
        .filter(({ kind, field }) => kind === 'missing' && field !== undefined)
        .map(({ text }) => text)
        .join(' · '),
    [byStep]
  )

  // Built fresh from the layout, then each node keeps its previous object unless something it shows changed.
  const nextNodes = useMemo<CanvasFlowNode[]>(() => {
    const lengths = new Map<string, number>()
    const listLength = (listId: string) => {
      const known = lengths.get(listId)
      if (known !== undefined) return known
      const length = movableLength(stepListById(rootSteps, listId) ?? [])
      lengths.set(listId, length)
      return length
    }
    return layout.nodes.map(node => {
      const placed = node.kind === 'step' || node.kind === 'ref' ? node : undefined
      const command = placed?.step.kind === 'action' ? commandByUses.get(placed.step.uses) : undefined
      return {
        id: node.id,
        type: node.kind,
        position: { x: node.x, y: node.y },
        width: node.width,
        height: node.height,
        handles: sideHandles(node.width, node.height),
        data: {
          node,
          occupied: occupiedSides.get(node.id) ?? [],
          selected: selectedStepKey === node.id,
          title: placed ? stepText.title(placed.step, command) : '',
          warning: warningOf(node.id),
          toFillIn: toFillIn(node.id),
          losesData: placed !== undefined && canLoseData(command, places.get(placed.listId)?.blockType ?? workflowType),
          command,
          canMoveDown: placed ? placed.index < listLength(placed.listId) - 1 : false,
          insertLabel: node.kind === 'add' ? insertLabel(node.insert) : '',
          place: node.kind === 'add' ? places.get(node.insert.listId) : undefined,
          startChips: node.kind === 'start' ? startChips : noStartChips
        },
        draggable: false,
        selectable: false,
        // The ground of a block lies below its steps and takes no clicks.
        ...(node.kind === 'frame' && { zIndex: -1, style: { pointerEvents: 'none' as const } }),
        connectable: node.kind === 'step' || node.kind === 'ref' || node.kind === 'start',
        className: selectedStepKey === node.id ? styles.selected : undefined
      }
    })
  }, [
    commandByUses,
    insertLabel,
    layout,
    occupiedSides,
    places,
    rootSteps,
    selectedStepKey,
    startChips,
    stepText,
    toFillIn,
    warningOf,
    workflowType
  ])
  // Steps glide to their new places when the layout changes, so an insert or a new path reads as movement.
  const nodes = useAnimatedPositions(useReusedItems(nextNodes, sameFlowNode), !reducedMotion, styles.entering)

  const nextEdges = useMemo<CanvasFlowEdge[]>(
    () =>
      layout.edges.map(edge => {
        // A line to or from an Add step placeholder leads to a step that does not exist yet: dashed, and never lit
        // up with the selected step.
        const pending = nodeById.get(edge.source)?.kind === 'add' || nodeById.get(edge.target)?.kind === 'add'
        const active = !pending && edgeIsActive(edge, selectedStepKey)
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          ...handlesFor(edge),
          type: 'canvas',
          data: {
            edge,
            outcomeValue: outcomeValueOf(edge),
            active,
            animate: !reducedMotion,
            insertLabel: edge.kind === 'flow' && edge.insert ? insertLabel(edge.insert) : '',
            place: edge.kind === 'flow' && edge.insert ? places.get(edge.insert.listId) : undefined
          },
          selectable: false,
          className: cn(
            styles.edge,
            active && styles.active,
            edge.kind === 'jump' && styles.loop,
            edge.kind === 'repeat' && styles.repeat,
            edge.outcome && styles[`outcome-${edge.outcome}`],
            pending && styles.pending
          ),
          // A flow runs top to bottom and ends in the next step's connection point, so only loops carry an arrow.
          ...(edge.kind === 'flow'
            ? {}
            : {
                markerEnd: {
                  type: MarkerType.ArrowClosed,
                  width: 14,
                  height: 14,
                  color: edge.kind === 'jump' ? 'var(--color-primary)' : 'var(--color-foreground-subtle)'
                }
              })
        }
      }),
    [insertLabel, layout, nodeById, outcomeValueOf, places, reducedMotion, selectedStepKey]
  )
  const edges = useReusedItems(nextEdges, sameFlowEdge)

  return (
    <CanvasActionsContext.Provider value={actions}>
      <CanvasCommandsContext.Provider value={commands}>
        <div
          ref={wrapperRef}
          role='region'
          aria-label={t('canvas.label')}
          className={cn(
            styles.canvas,
            connecting && styles.connecting,
            'relative size-full overflow-hidden bg-surface-canvas',
            !fitted && 'invisible'
          )}
          onDragOver={dragOver}
          onDragLeave={event => {
            if (!event.currentTarget.contains(event.relatedTarget as globalThis.Node | null)) dropTarget.set(null)
          }}
          onDrop={drop}
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onInit={instance => {
              flow.current = instance
              // Let the floating panels lay out before measuring them.
              requestAnimationFrame(() => {
                fit(0)
                setFitted(true)
              })
            }}
            proOptions={{ hideAttribution: true }}
            // Long workflows draw only what is on screen; declared connection points keep the other edges whole.
            onlyRenderVisibleElements
            minZoom={0.2}
            maxZoom={1.5}
            nodesDraggable={false}
            elementsSelectable={false}
            edgesFocusable={false}
            deleteKeyCode={null}
            panOnScroll
            zoomOnDoubleClick={false}
            connectionMode={ConnectionMode.Loose}
            connectionLineType={ConnectionLineType.SmoothStep}
            connectOnClick={false}
            isValidConnection={isValidConnection}
            onConnect={connect}
            onConnectStart={() => setConnecting(true)}
            onConnectEnd={connectEnd}
            onNodeClick={(_, node) => {
              if (node.type === 'step' || node.type === 'ref') onSelectStep(node.id)
            }}
            onPaneClick={() => onSelectStep(null)}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={16}
              size={1}
              color='hsl(var(--canvas-dot))'
            />
            <ZoomControls
              onFit={() => fit()}
              style={{ left: insets?.controlsLeft ?? edgeGap / 2, bottom: edgeGap / 2 }}
            />
          </ReactFlow>
        </div>
        <StepPlaceProvider place={pendingInsert ? places.get(pendingInsert.listId) : undefined}>
          <StepPickerDialog
            open={pendingInsert !== null}
            onOpenChange={open => {
              if (open) return
              setPendingInsert(null)
              const outcome = pendingOutcome.current
              pendingOutcome.current = null
              if (outcome && !outcome.added) actions.setOutcome(outcome.stepKey, 'onFailure', undefined)
            }}
            commands={commands}
            insertLabel={pendingInsert ? insertLabel(pendingInsert) : undefined}
            onAdd={choice => {
              if (pendingOutcome.current) pendingOutcome.current.added = true
              if (pendingInsert) onInsertChoice(pendingInsert, choice)
            }}
            onPaste={() => {
              if (pendingOutcome.current) pendingOutcome.current.added = true
              if (pendingInsert) pasteAt(pendingInsert)
            }}
          />
        </StepPlaceProvider>
      </CanvasCommandsContext.Provider>
    </CanvasActionsContext.Provider>
  )
}

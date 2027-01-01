'use client'

import { useContext, type CSSProperties } from 'react'
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type EdgeProps } from '@xyflow/react'
import { StepPlaceProvider } from '../shared/step-place-provider'
import { CanvasCommandsContext, useCanvasActions } from './workflow-canvas-actions'
import { CanvasAddStep } from './workflow-canvas-add-step'
import { type CanvasEdge } from './workflow-canvas-model'
import { OutcomeLabel } from './workflow-canvas-outcome-label'
import { useIsDropTarget, type CanvasFlowEdge } from './workflow-canvas-render-state'
import styles from './workflow-canvas.module.css'

const labelStyle = (x: number, y: number): CSSProperties => ({
  position: 'absolute',
  transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`,
  pointerEvents: 'all'
})

function CanvasEdgeView({
  id,
  data,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd
}: EdgeProps<CanvasFlowEdge>) {
  const actions = useCanvasActions()
  const commands = useContext(CanvasCommandsContext)
  const highlighted = useIsDropTarget(actions.dropTarget, id)
  const edge = data?.edge
  const looping = edge?.kind === 'jump' || edge?.kind === 'repeat'
  // One dot travels the selected step's connections, so the direction reads without the whole canvas moving.
  const travelling = Boolean(data?.active && data.animate && edge?.kind !== 'jump')
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 20,
    ...(looping ? { offset: 40 } : {})
  })
  if (!edge) return null
  const insert = edge.insert
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        interactionWidth={looping ? 16 : 0}
      />
      {travelling ? (
        <circle
          r={3}
          className={styles.travel}
        >
          <animateMotion
            dur='1.6s'
            repeatCount='indefinite'
            path={path}
          />
        </circle>
      ) : null}
      <EdgeLabelRenderer>
        {edge.kind === 'flow' &&
        edge.label &&
        edge.outcome &&
        edge.outcomeStepKey &&
        edge.source === edge.outcomeStepKey ? (
          <OutcomeLabel
            stepKey={edge.outcomeStepKey}
            outcome={edge.outcome}
            label={edge.label}
            current={data?.outcomeValue}
            style={labelStyle(targetX, targetY - 60)}
          />
        ) : null}
        {edge.kind === 'flow' && edge.label && !edge.outcome ? (
          <span
            style={labelStyle(targetX, targetY - 60)}
            className='nopan max-w-40 truncate rounded-full bg-surface-navigation px-2.5 py-0.5 text-xs font-medium text-foreground-muted'
          >
            {edge.label}
          </span>
        ) : null}
        {edge.kind === 'flow' && insert ? (
          <div style={labelStyle(edge.label ? targetX : labelX, edge.label ? targetY - 28 : labelY)}>
            <StepPlaceProvider place={data?.place}>
              <CanvasAddStep
                variant='edge'
                commands={commands}
                highlighted={highlighted}
                insertLabel={data?.insertLabel}
                onAdd={choice => actions.insertChoice(insert, choice)}
                onPaste={() => actions.pasteAt(insert)}
              />
            </StepPlaceProvider>
          </div>
        ) : null}
        {edge.kind === 'jump' && edge.refKey ? (
          <button
            type='button'
            style={labelStyle(labelX, labelY)}
            className='nopan nodrag rounded-full border border-primary/50 bg-background px-2 py-0.5 text-xs text-primary hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            onClick={() => actions.selectStep(edge.refKey ?? null)}
          >
            {edge.label}
          </button>
        ) : null}
        {edge.kind === 'repeat' ? (
          <span
            style={labelStyle(labelX, labelY)}
            className='nopan rounded-full bg-surface-navigation px-2.5 py-0.5 text-xs font-medium text-foreground-muted'
          >
            {edge.label}
          </span>
        ) : null}
      </EdgeLabelRenderer>
    </>
  )
}

export const edgeTypes = { canvas: CanvasEdgeView }

const edgeHandles: Record<CanvasEdge['kind'], { sourceHandle: string; targetHandle: string }> = {
  flow: { sourceHandle: 'bottom', targetHandle: 'top' },
  jump: { sourceHandle: 'right', targetHandle: 'right' },
  repeat: { sourceHandle: 'right', targetHandle: 'right' }
}

/** Failure and timeout lines leave an action from its side, so they read as a turn away from the main flow. */
export const handlesFor = (edge: CanvasEdge) =>
  edge.outcome && edge.outcome !== 'success' && edge.source === edge.outcomeStepKey
    ? { sourceHandle: 'right', targetHandle: 'top' }
    : edgeHandles[edge.kind]

export const edgeIsActive = (edge: CanvasEdge, selectedStepKey: string | null) =>
  selectedStepKey !== null &&
  (edge.kind === 'jump'
    ? edge.refKey === selectedStepKey
    : edge.source === selectedStepKey || edge.target === selectedStepKey)

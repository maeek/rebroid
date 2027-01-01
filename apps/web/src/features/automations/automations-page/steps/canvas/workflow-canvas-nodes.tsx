'use client'

import { useContext } from 'react'
import {
  IconClock,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconServer,
  IconServerOff,
  IconX,
  IconVariable,
  IconWebhook,
  type Icon
} from '@tabler/icons-react'
import { type NodeProps } from '@xyflow/react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { WORKFLOW_START_KEY } from '../shared/automation-step-selection'
import { StepPlaceProvider } from '../shared/step-place-provider'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { WorkflowInputDeclarationsContext } from '../value-ref/automation-input-bindings'
import { CanvasCommandsContext, useCanvasActions } from './workflow-canvas-actions'
import { CanvasAddStep } from './workflow-canvas-add-step'
import { useIsDropTarget, type CanvasFlowNode } from './workflow-canvas-render-state'
import { SideHandles } from './workflow-canvas-side-handles'
import { RefNodeView, StepNodeView } from './workflow-canvas-step-nodes'

function StartChip({ icon: ChipIcon, label, muted = false }: { icon: Icon; label: string; muted?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex max-w-32 shrink-0 items-center gap-1 rounded-full bg-foreground/6 px-2 py-0.5 text-xs',
        muted ? 'text-foreground-muted' : 'text-foreground'
      )}
    >
      <ChipIcon
        aria-hidden
        className='size-3 shrink-0'
      />
      <span className='truncate'>{label}</span>
    </span>
  )
}

/** How the workflow starts and the inputs it takes; selecting it opens them in the inspector. */
function StartNodeView({ data }: NodeProps<CanvasFlowNode>) {
  const t = useTranslations('automationSteps.start')
  const actions = useCanvasActions()
  const inputs = useContext(WorkflowInputDeclarationsContext)
  const typeName = useTranslations('sharedUi.machineType')
  const type = useContext(WorkflowMachineTypeContext)
  const { selected, startChips } = data
  // Outside of a workflow there is nothing to say about its machine.
  const machine = type !== undefined && {
    key: 'machine',
    icon: type === null ? IconServerOff : IconServer,
    label: typeName('name', { type: type === null ? 'none' : machineTypeWord(type) }),
    muted: type === null
  }
  const chips = [
    ...(machine ? [machine] : []),
    ...startChips.map(chip => ({
      key: `${chip.kind}:${chip.label}`,
      icon: chip.kind === 'schedule' ? IconClock : IconWebhook,
      label: chip.paused ? t('paused', { label: chip.label }) : chip.label,
      muted: chip.paused
    })),
    ...inputs.map(input => ({ key: `input:${input.key}`, icon: IconVariable, label: input.key, muted: false }))
  ]
  const shown = chips.slice(0, 3)
  return (
    <>
      <SideHandles
        connectable
        occupied={data.occupied}
      />
      <button
        type='button'
        aria-pressed={selected}
        aria-label={t('edit')}
        className={cn(
          'nopan grid size-full grid-rows-[3.25rem_minmax(0,1fr)] rounded-[1.25rem] border bg-[linear-gradient(to_bottom,color-mix(in_oklab,var(--color-primary)_12%,var(--color-surface-elevated)),var(--color-surface-elevated))] text-left shadow-control transition-[border-color,box-shadow] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          selected ? 'border-primary ring-2 ring-primary/30' : 'border-primary/45 hover:border-primary/70'
        )}
        onClick={() => actions.selectStep(WORKFLOW_START_KEY)}
      >
        <span className='flex min-w-0 items-center gap-2.5 px-3'>
          <span className='flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground'>
            <IconPlayerPlayFilled
              aria-hidden
              className='size-[18px]'
            />
          </span>
          <span className='grid min-w-0'>
            <span className='truncate text-sm font-medium'>{t('title')}</span>
            <span className='truncate text-xs text-foreground-muted'>
              {startChips.length ? t('manualAndAutomatic') : t('manual')}
            </span>
          </span>
        </span>
        <span className='flex min-w-0 items-center gap-1 overflow-hidden border-t border-surface-border/50 px-3'>
          {shown.length ? (
            shown.map(chip => (
              <StartChip
                key={chip.key}
                icon={chip.icon}
                label={chip.label}
                muted={chip.muted}
              />
            ))
          ) : (
            <span className='truncate text-xs text-foreground-muted'>{t('noInputs')}</span>
          )}
          {chips.length > shown.length ? (
            <span className='shrink-0 text-xs text-foreground-muted'>
              {t('more', { count: chips.length - shown.length })}
            </span>
          ) : null}
        </span>
      </button>
    </>
  )
}

const JunctionNodeView = () => (
  <>
    <SideHandles connectable={false} />
    <div className='size-full rounded-full border border-surface-border bg-background' />
  </>
)

function AddNodeView({ data }: NodeProps<CanvasFlowNode>) {
  const actions = useCanvasActions()
  const commands = useContext(CanvasCommandsContext)
  const highlighted = useIsDropTarget(actions.dropTarget, data.node.id)
  const node = data.node
  if (node.kind !== 'add') return null
  return (
    <>
      <SideHandles connectable={false} />
      <StepPlaceProvider place={data.place}>
        <CanvasAddStep
          variant='placeholder'
          commands={commands}
          highlighted={highlighted}
          insertLabel={data.insertLabel}
          onAdd={choice => actions.insertChoice(node.insert, choice)}
          onPaste={() => actions.pasteAt(node.insert)}
        />
      </StepPlaceProvider>
    </>
  )
}

/** The ground of a block whose steps run on other machines, or always at the end. */
function FrameNodeView({ data }: NodeProps<CanvasFlowNode>) {
  const { node } = data
  if (node.kind !== 'frame') return null
  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none size-full rounded-[1.75rem] border bg-foreground/3',
        node.atEnd ? 'border-dashed border-foreground-muted/50' : 'border-surface-border'
      )}
    />
  )
}

/** Where an outcome ends the run: stop it as finished, or fail it. */
function EndNodeView({ data }: NodeProps<CanvasFlowNode>) {
  const t = useTranslations('automationSteps.end')
  const actions = useCanvasActions()
  const node = data.node
  if (node.kind !== 'end') return null
  const failing = node.action === 'fail'
  const EndIcon = failing ? IconX : IconPlayerStopFilled
  return (
    <>
      <SideHandles connectable={false} />
      <button
        type='button'
        className={cn(
          'nopan flex size-full items-center justify-center gap-1.5 rounded-full border bg-surface-elevated text-xs font-medium shadow-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          failing ? 'border-danger/50 text-danger' : 'border-surface-border text-foreground-muted'
        )}
        onClick={() => actions.selectStep(node.stepKey)}
      >
        <EndIcon
          aria-hidden
          className='size-3.5'
        />
        {failing ? t('fail') : t('stop')}
      </button>
    </>
  )
}

export const nodeTypes = {
  end: EndNodeView,
  frame: FrameNodeView,
  step: StepNodeView,
  ref: RefNodeView,
  start: StartNodeView,
  junction: JunctionNodeView,
  add: AddNodeView
}

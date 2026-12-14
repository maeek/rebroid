'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  type RefObject
} from 'react'
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconArrowFork,
  IconArrowDown,
  IconArrowUp,
  IconClock,
  IconCopy,
  IconCopyPlus,
  IconDots,
  IconGitBranch,
  IconFocusCentered,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconTrash,
  IconX,
  IconVariable,
  IconWebhook,
  IconZoomIn,
  IconZoomOut,
  type Icon
} from '@tabler/icons-react'
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  ConnectionLineType,
  ConnectionMode,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeProps,
  type FinalConnectionState,
  type NodeProps,
  type ReactFlowInstance
} from '@xyflow/react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { defaultRefStep, type AutomationStepForm, type AutomationStepOutcomeForm } from '../../editor/builder-utils'
import { AutomationStepIcon } from '../catalog/automation-command-catalog'
import { STEP_DRAG_TYPE, stepGroupForStep, stepGroupToneClassName } from '../catalog/automation-step-palette'
import { useMediaQuery } from '../inspector/use-media-query'
import { StepLastRunStatus } from '../run-status/workflow-last-run'
import {
  cloneAutomationStep,
  copyAutomationStepToClipboard,
  readAutomationStepFromClipboard
} from '../shared/automation-step-clipboard'
import { withUniqueStepId } from '../shared/automation-step-create'
import { WORKFLOW_START_KEY } from '../shared/automation-step-selection'
import { stepSummary, stepTitle } from '../shared/automation-step-utils'
import {
  formJumpTargets,
  outcomeListId,
  ROOT_STEP_LIST_ID,
  stepListById,
  visitStepScopes
} from '../tree/automation-step-tree'
import { WorkflowInputDeclarationsContext } from '../value-ref/automation-input-bindings'
import { CanvasAddStep, StepPickerDialog } from './workflow-canvas-add-step'
import { withElseIf, withNewSwitchCase, withOutcome } from './workflow-canvas-branches'
import {
  layoutWorkflowCanvas,
  type CanvasEdge,
  type CanvasOutcome,
  type CanvasNode,
  type StepInsert,
  type WorkflowStartChip
} from './workflow-canvas-model'
import { stepDetailRows } from './workflow-canvas-node-details'
import {
  createDropTargetStore,
  sameFlowEdge,
  sameFlowNode,
  sideHandles,
  useAnimatedPositions,
  useIsDropTarget,
  useReusedItems,
  type CanvasFlowEdge,
  type CanvasFlowNode,
  type DropTargetStore
} from './workflow-canvas-render-state'
import styles from './workflow-canvas.module.css'
import type { StepReferenceIssues } from '../shared/automation-step-reference-issues'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationStepOutcomeKey } from '@rebroid/core/automation/definition'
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

type StepCanvasNode = Extract<CanvasNode, { kind: 'step' | 'ref' }>

/** A spot a step can be inserted at, in flow coordinates: on a connection or an Add step placeholder. */
type InsertPoint = { key: string; insert: StepInsert; x: number; y: number }

/**
 * What nodes and edges can do. The object never changes, so a node re-renders only when its own data does; each call
 * goes to the canvas's latest handlers.
 */
interface CanvasActions {
  selectStep: (key: string | null) => void
  moveStep: (node: StepCanvasNode, offset: -1 | 1) => void
  deleteStep: (node: StepCanvasNode) => void
  changeStep: (node: StepCanvasNode, step: AutomationStepForm) => void
  duplicate: (node: StepCanvasNode) => void
  /** Adds a ref after the step, aimed at the step itself, and selects it so its target can be changed. */
  addLoopAfter: (node: StepCanvasNode) => void
  /** Adds a case to a switch, or an "else if" to a condition. */
  addBranch: (node: StepCanvasNode) => void
  /** Sets what happens after an action ends a certain way; undefined restores the default. */
  setOutcome: (stepKey: string, key: AutomationStepOutcomeKey, outcome: AutomationStepOutcomeForm | undefined) => void
  insertChoice: (insert: StepInsert, choice: string) => void
  pasteAt: (insert: StepInsert) => void
  dropTarget: DropTargetStore
}

type CanvasHandlers = Omit<CanvasActions, 'dropTarget'>

const CanvasActionsContext = createContext<CanvasActions | null>(null)

/** The step catalog, for the pickers on connections and placeholders. */
const CanvasCommandsContext = createContext<AutomationCommand[]>([])

const useCanvasActions = () => {
  const actions = useContext(CanvasActionsContext)
  if (!actions) throw new Error('useCanvasActions must be used inside WorkflowCanvas.')
  return actions
}

const noStartChips: WorkflowStartChip[] = []

const copyStep = (step: AutomationStepForm) =>
  void copyAutomationStepToClipboard(step)
    .then(() => toast({ title: 'Block copied' }))
    .catch(error =>
      toast({
        title: 'Could not copy block',
        description: error instanceof Error ? error.message : 'Clipboard access failed.',
        variant: 'danger'
      })
    )

const sides = [
  ['top', Position.Top],
  ['right', Position.Right],
  ['bottom', Position.Bottom],
  ['left', Position.Left]
] as const

const handleTitle = (side: (typeof sides)[number][0], failurePath: boolean) => {
  if (side === 'top') return 'Drag to add a step before this one, or to an earlier step to loop back to it'
  if (side !== 'bottom' && failurePath)
    return 'Drag to add what happens when this step fails, or to an earlier step to loop back to it'
  return 'Drag to add the next step, or to an earlier step to loop back to it'
}

/**
 * A connection point on every side. In loose mode each one can start or end a connection: dragging from one to empty
 * canvas adds a step, and dropping on an earlier step loops back to it.
 */
const SideHandles = ({
  connectable,
  occupied = [],
  failurePath = false
}: {
  connectable: boolean
  occupied?: string[]
  /** An action's sides start the path it takes when it fails. */
  failurePath?: boolean
}) => (
  <>
    {sides.map(([id, position]) => (
      <Handle
        key={id}
        id={id}
        type='source'
        position={position}
        isConnectable={connectable}
        title={connectable ? handleTitle(id, failurePath) : undefined}
        className={cn(
          connectable ? styles.handle : styles.hiddenHandle,
          connectable && (occupied.includes(id) ? styles.occupied : styles.free)
        )}
      />
    ))}
  </>
)

type MenuItem = [label: string, icon: Icon, run: () => void, disabled?: boolean]

/** Adds an outcome path to an action that has none for that ending yet. */
const outcomeMenuItems = (node: StepCanvasNode, actions: CanvasActions): Array<MenuItem | 'separator'> => {
  const { step } = node
  if (step.kind !== 'action') return []
  const missing = (key: AutomationStepOutcomeKey) => step.outcomes?.[key] === undefined
  const items: MenuItem[] = []
  if (missing('onFailure'))
    items.push(['Add a path for failure', IconArrowFork, () => actions.setOutcome(node.id, 'onFailure', { steps: [] })])
  if (missing('onTimeout'))
    items.push(['Add a path for timeout', IconClock, () => actions.setOutcome(node.id, 'onTimeout', { steps: [] })])
  if (missing('onFailure'))
    items.push(['Continue if it fails', IconArrowDown, () => actions.setOutcome(node.id, 'onFailure', 'continue')])
  return items.length ? [...items, 'separator'] : []
}

const outcomeKeys: Record<CanvasOutcome, AutomationStepOutcomeKey> = {
  success: 'onSuccess',
  failure: 'onFailure',
  timeout: 'onTimeout'
}

const outcomeChoices: Array<[label: string, value: AutomationStepOutcomeForm]> = [
  ['Continue to the next step', 'continue'],
  ['Run steps, then continue', { steps: [] }],
  ['Stop the run', 'stop'],
  ['Fail the run', 'fail']
]

const sameOutcome = (a: AutomationStepOutcomeForm | undefined, b: AutomationStepOutcomeForm) =>
  typeof a === 'object' && a !== null ? typeof b === 'object' : a === b

/** The label on an outcome connection; it opens a menu that changes what the outcome does. */
function OutcomeLabel({
  stepKey,
  outcome,
  label,
  current,
  style
}: {
  stepKey: string
  outcome: CanvasOutcome
  label: string
  current: AutomationStepOutcomeForm | undefined
  style: CSSProperties
}) {
  const actions = useCanvasActions()
  const key = outcomeKeys[outcome]
  return (
    <div style={style}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type='button'
            aria-label={`${label}: change what happens`}
            className={cn(
              'nopan nodrag max-w-40 truncate rounded-full border bg-background px-2.5 py-0.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              styles[`label-${outcome}`]
            )}
          >
            {label}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align='start'
          className='min-w-48 p-2'
        >
          {outcomeChoices.map(([choiceLabel, value]) => (
            <DropdownMenuItem
              key={choiceLabel}
              className='gap-2 px-3 py-2'
              disabled={sameOutcome(current ?? (outcome === 'success' ? 'continue' : undefined), value)}
              onSelect={() => actions.setOutcome(stepKey, key, value)}
            >
              {choiceLabel}
            </DropdownMenuItem>
          ))}
          {outcome !== 'success' ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className='gap-2 px-3 py-2'
                onSelect={() => actions.setOutcome(stepKey, key, undefined)}
              >
                <IconX className='size-4' />
                Remove this path
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function ToolbarButton({
  label,
  icon: ItemIcon,
  run,
  danger = false
}: {
  label: string
  icon: Icon
  run: () => void
  danger?: boolean
}) {
  return (
    <Button
      type='button'
      variant='ghost'
      size='icon-sm'
      aria-label={label}
      title={label}
      className={cn('nopan nodrag size-7', danger && 'hover:text-danger')}
      onClick={event => {
        event.stopPropagation()
        run()
      }}
    >
      <ItemIcon
        aria-hidden
        className='size-4'
      />
    </Button>
  )
}

/** Duplicate, loop back and delete above a step on hover or selection; the rest sit in its menu. */
function StepToolbar({ node, canMoveDown }: { node: StepCanvasNode; canMoveDown: boolean }) {
  const actions = useCanvasActions()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const items: Array<MenuItem | 'separator'> = [
    ['Move step up', IconArrowUp, () => actions.moveStep(node, -1), node.index === 0],
    ['Move step down', IconArrowDown, () => actions.moveStep(node, 1), !canMoveDown],
    'separator',
    ...outcomeMenuItems(node, actions),
    ['Copy', IconCopy, () => copyStep(node.step)]
  ]
  return (
    <div className={cn(styles.toolbar, 'absolute right-0 bottom-full pb-1.5')}>
      <div
        role='toolbar'
        aria-label='Step actions'
        className='flex items-center gap-0.5 rounded-control bg-surface-navigation p-0.5 shadow-control'
      >
        <ToolbarButton
          label='Duplicate'
          icon={IconCopyPlus}
          run={() => actions.duplicate(node)}
        />
        {node.kind === 'step' ? (
          <ToolbarButton
            label='Loop back from here'
            icon={IconArrowBackUp}
            run={() => actions.addLoopAfter(node)}
          />
        ) : null}
        <ToolbarButton
          label='Delete'
          icon={IconTrash}
          danger
          run={() => actions.deleteStep(node)}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={triggerRef}
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label='Step menu'
              className='nopan nodrag size-7'
              onClick={event => {
                event.stopPropagation()
                actions.selectStep(node.id)
              }}
            >
              <IconDots className='size-4' />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            finalFocus={triggerRef}
            align='end'
            className='min-w-40 p-2'
          >
            {items.map((item, index) => {
              if (item === 'separator') return <DropdownMenuSeparator key={`separator-${index}`} />
              const [label, ItemIcon, run, disabled] = item
              return (
                <DropdownMenuItem
                  key={label}
                  className='gap-2 px-3 py-2'
                  disabled={disabled}
                  onSelect={run}
                >
                  <ItemIcon className='size-4' />
                  {label}
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

/** The part of a node that selects its step; Alt+arrows move it. */
function SelectStepButton({
  node,
  title,
  selected,
  canMoveDown,
  className,
  children
}: {
  node: StepCanvasNode
  title: string
  selected: boolean
  canMoveDown: boolean
  className?: string
  children: ReactNode
}) {
  const actions = useCanvasActions()
  return (
    <button
      type='button'
      data-step-select={node.id}
      aria-pressed={selected}
      aria-label={`Edit step ${node.index + 1}: ${title}`}
      aria-keyshortcuts='Alt+ArrowUp Alt+ArrowDown Delete'
      className={cn(
        'grid min-w-0 rounded-control text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
      onClick={() => actions.selectStep(node.id)}
      onKeyDown={event => {
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        if (event.key === 'ArrowUp' && node.index > 0) actions.moveStep(node, -1)
        else if (event.key === 'ArrowDown' && canMoveDown) actions.moveStep(node, 1)
        else return
        event.preventDefault()
      }}
    >
      {children}
    </button>
  )
}

/** A small number field on a card, for the one setting a block is mostly about. */
function InlineNumber({
  label,
  value,
  max,
  suffix,
  onChange
}: {
  label: string
  value: number
  max: number
  suffix?: string
  onChange: (value: number) => void
}) {
  return (
    <label className='nopan nodrag flex items-center gap-1.5 text-xs text-foreground-muted'>
      {label}
      <input
        type='number'
        inputMode='numeric'
        min={1}
        max={max}
        value={value}
        className='h-6 w-14 rounded-control border border-surface-border/70 bg-background px-1.5 text-xs text-foreground tabular-nums focus-visible:border-primary focus-visible:outline-none'
        onChange={event => {
          const next = Math.round(Number(event.target.value))
          if (Number.isFinite(next) && next >= 1 && next <= max) onChange(next)
        }}
      />
      {suffix}
    </label>
  )
}

/** Adds a branch on the card itself: a case for a switch, an "else if" for a condition. */
function AddBranchButton({ node }: { node: StepCanvasNode }) {
  const actions = useCanvasActions()
  const { step } = node
  if (step.kind !== 'switch' && step.kind !== 'condition') return null
  const label = step.kind === 'switch' ? 'Add case' : 'Add else if'
  const description =
    step.kind === 'switch' ? 'Add a case to this switch' : 'Add another check that runs when this one does not match'
  return (
    <button
      type='button'
      title={description}
      aria-label={`${label}: ${description.toLowerCase()}`}
      className='nopan nodrag inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-surface-border/70 px-2 text-xs text-foreground-muted transition-colors duration-150 ease-out hover:border-primary/60 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      onClick={event => {
        event.stopPropagation()
        actions.addBranch(node)
      }}
    >
      <IconGitBranch
        aria-hidden
        className='size-3.5'
      />
      {label}
    </button>
  )
}

function StepDetails({ node }: { node: StepCanvasNode }) {
  const actions = useCanvasActions()
  const { step } = node
  if (step.kind === 'switch' || step.kind === 'condition') {
    return (
      <div className='flex min-w-0 items-center gap-2 text-xs'>
        <p className='min-w-0 flex-1 truncate'>{stepSummary(step)}</p>
        <AddBranchButton node={node} />
      </div>
    )
  }
  if (step.kind === 'repeat' && step.mode === 'count') {
    return (
      <InlineNumber
        label='Run'
        suffix={step.count === 1 ? 'time' : 'times'}
        value={step.count}
        max={1000}
        onChange={count => actions.changeStep(node, { ...step, count })}
      />
    )
  }
  // The action's own summary first, in words; then a line of simple settings the summary does not already say.
  const summary = stepSummary(step)
  const rows = stepDetailRows(step, summary)
  return (
    <div className='grid gap-0.5 text-xs'>
      {summary ? <p className='truncate'>{summary}</p> : null}
      {rows.length ? (
        <p className='truncate text-foreground-muted'>
          {rows.map((row, index) => (
            <span key={row.label}>
              {index ? ' · ' : null}
              {row.label} <span className='text-foreground'>{row.value}</span>
            </span>
          ))}
        </p>
      ) : null}
      {!summary && !rows.length ? <p className='truncate text-foreground-muted'>No settings</p> : null}
    </div>
  )
}

function StepNodeView({ data }: NodeProps<CanvasFlowNode>) {
  const { node, selected, title, broken, canMoveDown } = data
  if (node.kind !== 'step') return null
  const { step } = node
  return (
    <>
      <SideHandles
        connectable
        occupied={data.occupied}
        failurePath={step.kind === 'action'}
      />
      <StepToolbar
        node={node}
        canMoveDown={canMoveDown}
      />
      <div
        className={cn(
          'grid size-full grid-rows-[3.25rem_minmax(0,1fr)] rounded-panel border bg-surface-elevated shadow-control transition-[border-color,box-shadow] duration-150 ease-out',
          selected ? 'border-primary/70 ring-2 ring-primary/25' : 'border-surface-border/60 hover:border-surface-border'
        )}
      >
        <div className='flex min-w-0 items-center gap-2.5 px-3'>
          <span
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-control',
              stepGroupToneClassName(stepGroupForStep(step))
            )}
          >
            <AutomationStepIcon
              step={step}
              className='size-[18px]'
            />
          </span>
          <SelectStepButton
            node={node}
            title={title}
            selected={selected}
            canMoveDown={canMoveDown}
            className='flex-1'
          >
            <span className='truncate text-sm font-medium'>{title}</span>
            <span className='truncate font-mono text-xs text-foreground-muted'>{step.id}</span>
          </SelectStepButton>
          {broken ? (
            <IconAlertTriangle
              aria-label='Broken reference'
              className='size-4 shrink-0 text-warning'
            />
          ) : null}
          <StepLastRunStatus stepId={step.id} />
        </div>
        <div className='flex min-w-0 items-center border-t border-surface-border/50 px-3'>
          <div className='min-w-0 flex-1'>
            <StepDetails node={node} />
          </div>
        </div>
      </div>
    </>
  )
}

function RefNodeView({ data }: NodeProps<CanvasFlowNode>) {
  const actions = useCanvasActions()
  const { node, selected, title, canMoveDown } = data
  if (node.kind !== 'ref' || node.step.kind !== 'ref') return null
  const step = node.step
  return (
    <>
      <SideHandles
        connectable
        occupied={data.occupied}
      />
      <StepToolbar
        node={node}
        canMoveDown={canMoveDown}
      />
      <div
        className={cn(
          'flex size-full items-center gap-2 rounded-full border border-dashed bg-surface-elevated pr-2 pl-3 text-sm transition-[border-color,box-shadow] duration-150 ease-out',
          selected ? 'border-primary ring-2 ring-primary/25' : 'border-primary/50 hover:border-primary'
        )}
      >
        <IconArrowBackUp
          aria-hidden
          className='size-4 shrink-0 text-primary'
        />
        <SelectStepButton
          node={node}
          title={title}
          selected={selected}
          canMoveDown={canMoveDown}
          className='flex-1'
        >
          <span className='truncate text-xs'>
            Go back to <span className='font-mono'>{step.target || '…'}</span>
          </span>
        </SelectStepButton>
        <InlineNumber
          label='Max'
          value={step.maxJumps}
          max={1000}
          onChange={maxJumps => actions.changeStep(node, { ...step, maxJumps })}
        />
      </div>
    </>
  )
}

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
  const actions = useCanvasActions()
  const inputs = useContext(WorkflowInputDeclarationsContext)
  const { selected, startChips } = data
  const chips = [
    ...startChips.map(chip => ({
      key: `${chip.kind}:${chip.label}`,
      icon: chip.kind === 'schedule' ? IconClock : IconWebhook,
      label: chip.paused ? `${chip.label} (paused)` : chip.label,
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
        aria-label='Edit how the workflow starts and its inputs'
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
            <span className='truncate text-sm font-medium'>Start</span>
            <span className='truncate text-xs text-foreground-muted'>
              {startChips.length ? 'Manual and automatic starts' : 'Started manually'}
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
            <span className='truncate text-xs text-foreground-muted'>No inputs. Select to add one.</span>
          )}
          {chips.length > shown.length ? (
            <span className='shrink-0 text-xs text-foreground-muted'>+{chips.length - shown.length}</span>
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
      <CanvasAddStep
        variant='placeholder'
        commands={commands}
        highlighted={highlighted}
        insertLabel={data.insertLabel}
        onAdd={choice => actions.insertChoice(node.insert, choice)}
        onPaste={() => actions.pasteAt(node.insert)}
      />
    </>
  )
}

/** Where an outcome ends the run: stop it as finished, or fail it. */
function EndNodeView({ data }: NodeProps<CanvasFlowNode>) {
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
        {failing ? 'Fail run' : 'Stop run'}
      </button>
    </>
  )
}

const nodeTypes = {
  end: EndNodeView,
  step: StepNodeView,
  ref: RefNodeView,
  start: StartNodeView,
  junction: JunctionNodeView,
  add: AddNodeView
}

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
            <CanvasAddStep
              variant='edge'
              commands={commands}
              highlighted={highlighted}
              insertLabel={data?.insertLabel}
              onAdd={choice => actions.insertChoice(insert, choice)}
              onPaste={() => actions.pasteAt(insert)}
            />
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

const edgeTypes = { canvas: CanvasEdgeView }

const ZoomControls = ({ onFit, style }: { onFit: () => void; style?: CSSProperties }) => {
  const { zoomIn, zoomOut } = useReactFlow()
  const controls: [label: string, icon: Icon, run: () => void][] = [
    ['Zoom in', IconZoomIn, () => void zoomIn({ duration: 150 })],
    ['Zoom out', IconZoomOut, () => void zoomOut({ duration: 150 })],
    ['Fit to view', IconFocusCentered, onFit]
  ]
  return (
    <Panel
      position='bottom-left'
      style={style}
      // Phones zoom with a pinch and fit from the editor bar.
      className='!m-0 flex gap-0.5 rounded-panel bg-surface-navigation p-1 max-lg:hidden'
    >
      {controls.map(([label, ControlIcon, run]) => (
        <Button
          key={label}
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={label}
          title={label}
          onClick={run}
        >
          <ControlIcon className='size-4' />
        </Button>
      ))}
    </Panel>
  )
}

const edgeHandles: Record<CanvasEdge['kind'], { sourceHandle: string; targetHandle: string }> = {
  flow: { sourceHandle: 'bottom', targetHandle: 'top' },
  jump: { sourceHandle: 'right', targetHandle: 'right' },
  repeat: { sourceHandle: 'right', targetHandle: 'right' }
}

/** Failure and timeout lines leave an action from its side, so they read as a turn away from the main flow. */
const handlesFor = (edge: CanvasEdge) =>
  edge.outcome && edge.outcome !== 'success' && edge.source === edge.outcomeStepKey
    ? { sourceHandle: 'right', targetHandle: 'top' }
    : edgeHandles[edge.kind]

const edgeIsActive = (edge: CanvasEdge, selectedStepKey: string | null) =>
  selectedStepKey !== null &&
  (edge.kind === 'jump'
    ? edge.refKey === selectedStepKey
    : edge.source === selectedStepKey || edge.target === selectedStepKey)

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
  referenceIssues,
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
  commands: AutomationCommand[]
  commandByUses: ReadonlyMap<string, AutomationCommand>
  selectedStepKey: string | null
  referenceIssues?: ReadonlyMap<string, StepReferenceIssues>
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
  const layout = useMemo(() => layoutWorkflowCanvas(rootSteps), [rootSteps])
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
      // Steps off screen are never drawn, so never measured: fit by their declared sizes, or only the drawn ones count.
      void flow.current?.fitView({ duration, maxZoom: 1, padding: fitPadding(measured), includeHiddenNodes: true })
    },
    [getInsets]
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
    visitStepScopes(rootSteps, (step, id) => {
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
        return `before ${stepTitle(before, before.kind === 'action' ? commandByUses.get(before.uses) : undefined)}`
      }
      return insert.listId === ROOT_STEP_LIST_ID ? 'at the end' : 'at the end of this branch'
    },
    [commandByUses, rootSteps]
  )

  const pasteAt = useCallback(
    (insert: StepInsert) => {
      readAutomationStepFromClipboard(rootSteps)
        .then(step => {
          if (!step) {
            toast({ title: 'Clipboard does not contain a workflow block', variant: 'danger' })
            return
          }
          onInsertStep(insert, step)
          toast({ title: 'Block pasted' })
        })
        .catch(error =>
          toast({
            title: 'Could not paste block',
            description: error instanceof Error ? error.message : 'Clipboard access failed.',
            variant: 'danger'
          })
        )
    },
    [onInsertStep, rootSteps]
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

  // Built fresh from the layout, then each node keeps its previous object unless something it shows changed.
  const nextNodes = useMemo<CanvasFlowNode[]>(() => {
    const lengths = new Map<string, number>()
    const listLength = (listId: string) => {
      const known = lengths.get(listId)
      if (known !== undefined) return known
      const length = stepListById(rootSteps, listId)?.length ?? 0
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
          title: placed ? stepTitle(placed.step, command) : '',
          broken: Boolean(referenceIssues?.has(node.id)),
          canMoveDown: placed ? placed.index < listLength(placed.listId) - 1 : false,
          insertLabel: node.kind === 'add' ? insertLabel(node.insert) : '',
          startChips: node.kind === 'start' ? startChips : noStartChips
        },
        draggable: false,
        selectable: false,
        connectable: node.kind === 'step' || node.kind === 'ref' || node.kind === 'start',
        className: selectedStepKey === node.id ? styles.selected : undefined
      }
    })
  }, [commandByUses, insertLabel, layout, occupiedSides, referenceIssues, rootSteps, selectedStepKey, startChips])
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
            insertLabel: edge.kind === 'flow' && edge.insert ? insertLabel(edge.insert) : ''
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
    [insertLabel, layout, nodeById, outcomeValueOf, reducedMotion, selectedStepKey]
  )
  const edges = useReusedItems(nextEdges, sameFlowEdge)

  return (
    <CanvasActionsContext.Provider value={actions}>
      <CanvasCommandsContext.Provider value={commands}>
        <div
          ref={wrapperRef}
          role='region'
          aria-label='Workflow canvas'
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
      </CanvasCommandsContext.Provider>
    </CanvasActionsContext.Provider>
  )
}

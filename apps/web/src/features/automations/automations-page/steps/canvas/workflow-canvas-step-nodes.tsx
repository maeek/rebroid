'use client'

import { useContext, type ReactNode } from 'react'
import { IconAlertTriangle, IconArrowBackUp, IconGitBranch } from '@tabler/icons-react'
import { type NodeProps } from '@xyflow/react'
import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { useStepSummary, type StepSummary, type SummaryPart } from '../../actions/management/step-summary'
import { AutomationStepIcon } from '../catalog/automation-command-catalog'
import { stepGroupForStep, stepGroupToneClassName } from '../catalog/step-groups'
import { StepLastRunStatus } from '../run-status/workflow-last-run'
import { outputWords, StepNamesContext, useStepText, type StepsTranslator } from '../shared/automation-step-utils'
import { DataLossMark } from '../shared/data-loss-mark'
import { useCanvasActions, type StepCanvasNode } from './workflow-canvas-actions'
import { stepDetailRows } from './workflow-canvas-node-details'
import { type CanvasFlowNode } from './workflow-canvas-render-state'
import { SideHandles } from './workflow-canvas-side-handles'
import { StepToolbar } from './workflow-canvas-step-toolbar'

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
  const t = useTranslations('automationSteps.stepNode')
  const actions = useCanvasActions()
  return (
    <button
      type='button'
      data-step-select={node.id}
      aria-pressed={selected}
      aria-label={t('edit', { position: node.index + 1, step: title })}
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
  const t = useTranslations('automationSteps.stepNode')
  const actions = useCanvasActions()
  const { step } = node
  if (step.kind !== 'switch' && step.kind !== 'condition') return null
  const label = step.kind === 'switch' ? t('addCase') : t('addElseIf')
  const description = step.kind === 'switch' ? t('addCaseDescription') : t('addElseIfDescription')
  return (
    <button
      type='button'
      title={description}
      aria-label={step.kind === 'switch' ? t('addCaseLabel') : t('addElseIfLabel')}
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

/** A result reads as `step-id → output` in a summary, and by the name of the step on a card. */
const withStepName = (t: StepsTranslator, text: string, names: ReadonlyMap<string, string>) => {
  const [id, output] = text.split(' → ')
  const name = output === undefined ? undefined : names.get(id)
  return name ? `${name} → ${outputWords(t, output)}` : text
}

/** A value that only a run knows, such as the result of an earlier step, drawn apart from what is set. */
const Parts = ({ parts }: { parts: SummaryPart[] }) => {
  const t = useTranslations('automationSteps')
  const names = useContext(StepNamesContext)
  return parts.map(({ text, bound }, index) =>
    bound ? (
      <span
        key={index}
        className='rounded-sm bg-primary/10 px-1 text-primary'
      >
        {withStepName(t, text, names)}
      </span>
    ) : (
      <span key={index}>{text}</span>
    )
  )
}

/** What a step still needs. It is nobody's mistake yet, so it only looks unfinished. */
const ToFillIn = ({ text }: { text: string }) => (
  <p className='truncate text-foreground-muted underline decoration-dotted underline-offset-4'>{text}</p>
)

function StepDetails({ node, summary, toFillIn }: { node: StepCanvasNode; summary: StepSummary; toFillIn: string }) {
  const stepText = useStepText()
  const names = useContext(StepNamesContext)
  const { t } = stepText
  const format = useFormatters()
  const actions = useCanvasActions()
  const { step } = node
  if (toFillIn)
    return (
      <div className='text-xs'>
        <ToFillIn text={toFillIn} />
      </div>
    )
  if (step.kind === 'switch' || step.kind === 'condition') {
    return (
      <div className='flex min-w-0 items-center gap-2 text-xs'>
        <p className='min-w-0 flex-1 truncate'>{stepText.summary(step)}</p>
        <AddBranchButton node={node} />
      </div>
    )
  }
  if (step.kind === 'repeat' && step.mode === 'count') {
    return (
      <InlineNumber
        label={t('stepNode.run')}
        suffix={t('stepNode.timesSuffix', { count: step.count })}
        value={step.count}
        max={1000}
        onChange={count => actions.changeStep(node, { ...step, count })}
      />
    )
  }
  const { values } = summary
  if (values.length)
    return (
      <p className='truncate text-xs text-foreground-muted'>
        {values.map(({ field, label, parts }, index) => (
          <span key={field}>
            {index ? ' · ' : null}
            {label}{' '}
            <span className='text-foreground'>
              <Parts parts={parts} />
            </span>
          </span>
        ))}
      </p>
    )
  if (summary.object) return null
  // The action's own summary first, in words; then a line of simple settings the summary does not already say.
  const words = stepText.summary(step, names)
  const rows = stepDetailRows(step, words, 2, {
    on: t('stepNode.on'),
    off: t('stepNode.off'),
    input: name => t('stepNode.input', { name }),
    setting: key => {
      const name = `stepNode.settings.${key}` as Parameters<typeof t.has>[0]
      return t.has(name) ? asDynamicTranslator(t)(name) : undefined
    },
    seconds: value => t('stepNode.seconds', { value: format.number(value) })
  })
    .map(({ label, value }) => ({ label, value: withStepName(t, value, names) }))
    .filter(({ value }) => !words.includes(value))
  return (
    <div className='grid gap-0.5 text-xs'>
      {words ? <p className='truncate'>{words}</p> : null}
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
      {!words && !rows.length ? <p className='truncate text-foreground-muted'>{t('stepNode.noSettings')}</p> : null}
    </div>
  )
}

export function StepNodeView({ data }: NodeProps<CanvasFlowNode>) {
  const stepText = useStepText()
  const summaryOf = useStepSummary()
  const { node, selected, title, warning, toFillIn, losesData, command, canMoveDown } = data
  if (node.kind !== 'step') return null
  const { step } = node
  const summary = summaryOf(step, command)
  // A step with a name of its own says below it what it does, unless what it is about says more.
  const type = step.name?.trim() ? stepText.type(step, command) : ''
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
            {summary.object || type ? (
              <span className='truncate text-xs text-foreground-muted'>
                {summary.object ? <Parts parts={summary.object} /> : type}
              </span>
            ) : null}
          </SelectStepButton>
          {warning ? (
            <IconAlertTriangle
              role='img'
              aria-label={warning}
              className='size-4 shrink-0 text-warning'
            />
          ) : null}
          <StepLastRunStatus stepId={step.id} />
        </div>
        <div className='flex min-w-0 items-center border-t border-surface-border/50 px-3'>
          <div className='min-w-0 flex-1'>
            <StepDetails
              node={node}
              summary={summary}
              toFillIn={toFillIn}
            />
          </div>
          {losesData ? <DataLossMark className='ml-2' /> : null}
        </div>
      </div>
    </>
  )
}

export function RefNodeView({ data }: NodeProps<CanvasFlowNode>) {
  const t = useTranslations('automationSteps.stepNode')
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
            {t.rich('goBackTo', {
              target: step.target || '…',
              mono: chunks => <span className='font-mono'>{chunks}</span>
            })}
          </span>
        </SelectStepButton>
        <InlineNumber
          label={t('max')}
          value={step.maxJumps}
          max={1000}
          onChange={maxJumps => actions.changeStep(node, { ...step, maxJumps })}
        />
      </div>
    </>
  )
}

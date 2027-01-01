'use client'

import { useRef } from 'react'
import {
  IconArrowBackUp,
  IconArrowFork,
  IconArrowDown,
  IconArrowUp,
  IconClock,
  IconCopy,
  IconCopyPlus,
  IconDots,
  IconTrash,
  type Icon
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useFailureText, type FailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { copyAutomationStepToClipboard } from '../shared/automation-step-clipboard'
import { type StepsTranslator } from '../shared/automation-step-utils'
import { useCanvasActions, type CanvasActions, type StepCanvasNode } from './workflow-canvas-actions'
import styles from './workflow-canvas.module.css'
import type { AutomationStepForm } from '../../editor/step-form'
import type { AutomationStepOutcomeKey } from '@rebroid/core/automation/definition'

const copyStep = (t: StepsTranslator, failureText: FailureText, step: AutomationStepForm) =>
  void copyAutomationStepToClipboard(step)
    .then(() => toast({ title: t('clipboard.copied') }))
    .catch((error: unknown) => failureText.toast(t('clipboard.copyFailed'), error))

type MenuItem = [label: string, icon: Icon, run: () => void, disabled?: boolean]

/** Adds an outcome path to an action that has none for that ending yet. */
const outcomeMenuItems = (
  t: StepsTranslator,
  node: StepCanvasNode,
  actions: CanvasActions
): Array<MenuItem | 'separator'> => {
  const { step } = node
  if (step.kind !== 'action') return []
  const missing = (key: AutomationStepOutcomeKey) => step.outcomes?.[key] === undefined
  const items: MenuItem[] = []
  if (missing('onFailure'))
    items.push([
      t('toolbar.addFailurePath'),
      IconArrowFork,
      () => actions.setOutcome(node.id, 'onFailure', { steps: [] })
    ])
  if (missing('onTimeout'))
    items.push([t('toolbar.addTimeoutPath'), IconClock, () => actions.setOutcome(node.id, 'onTimeout', { steps: [] })])
  if (missing('onFailure'))
    items.push([
      t('toolbar.continueOnFailure'),
      IconArrowDown,
      () => actions.setOutcome(node.id, 'onFailure', 'continue')
    ])
  return items.length ? [...items, 'separator'] : []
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
export function StepToolbar({ node, canMoveDown }: { node: StepCanvasNode; canMoveDown: boolean }) {
  const t = useTranslations('automationSteps')
  const tCommon = useTranslations('common')
  const failureText = useFailureText()
  const actions = useCanvasActions()
  const triggerRef = useRef<HTMLButtonElement>(null)
  // What always runs at the end is there once, and last.
  const isEnd = node.step.kind === 'always'
  const moves: Array<MenuItem | 'separator'> = [
    [t('stepMenu.moveUp'), IconArrowUp, () => actions.moveStep(node, -1), node.index === 0],
    [t('stepMenu.moveDown'), IconArrowDown, () => actions.moveStep(node, 1), !canMoveDown],
    'separator'
  ]
  const items: Array<MenuItem | 'separator'> = [
    ...(isEnd ? [] : moves),
    ...outcomeMenuItems(t, node, actions),
    [tCommon('copy.action'), IconCopy, () => copyStep(t, failureText, node.step)]
  ]
  return (
    <div className={cn(styles.toolbar, 'absolute right-0 bottom-full pb-1.5')}>
      <div
        role='toolbar'
        aria-label={t('toolbar.label')}
        className='flex items-center gap-0.5 rounded-control bg-surface-navigation p-0.5 shadow-control'
      >
        {isEnd ? null : (
          <ToolbarButton
            label={t('stepMenu.duplicate')}
            icon={IconCopyPlus}
            run={() => actions.duplicate(node)}
          />
        )}
        {node.kind === 'step' && !isEnd ? (
          <ToolbarButton
            label={t('toolbar.loopBack')}
            icon={IconArrowBackUp}
            run={() => actions.addLoopAfter(node)}
          />
        ) : null}
        <ToolbarButton
          label={t('toolbar.delete')}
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
              aria-label={t('toolbar.menu')}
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

'use client'

import { useState } from 'react'
import { IconAlertTriangle, IconBell, IconCheck, IconChevronRight, IconClock, IconListCheck } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { cn } from '@/lib/utils'
import { isWarning } from '../../steps/shared/workflow-problems-context'
import type { WorkflowProblem } from './workflow-problems'

type ListProps = {
  problems: readonly WorkflowProblem[]
  tried: boolean
  /** What people call the step of a problem. Empty for the workflow as a whole. */
  stepName: (stepKey: string | null) => string
  onPick: (problem: WorkflowProblem) => void
  /** A common job that runs by itself ends with when. */
  onAskWhen?: () => void
  /** Nobody watches such a job, so it also offers a message. */
  onTellMe?: () => void
}

const entryClassName =
  'grid w-full min-w-0 grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-2.5 rounded-control px-2 py-2 text-left text-sm enabled:hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11'

/** What nothing waits for, but what such a job is not finished without. */
const Offer = ({
  Icon,
  title,
  detail,
  onClick
}: {
  Icon: typeof IconClock
  title: string
  detail: string
  onClick: () => void
}) => (
  <li>
    <button
      type='button'
      className={entryClassName}
      onClick={onClick}
    >
      <Icon
        aria-hidden
        className='size-4 text-foreground-muted'
      />
      <span className='grid min-w-0 gap-0.5'>
        <span>{title}</span>
        <span className='text-xs text-foreground-muted'>{detail}</span>
      </span>
      <IconChevronRight
        aria-hidden
        className='size-4 text-foreground-muted'
      />
    </button>
  </li>
)

/** Everything left to do, each entry leading to its field. */
const ProblemList = ({ problems, tried, stepName, onPick, onAskWhen, onTellMe }: ListProps) => {
  const t = useTranslations('workflowEditorBlocks.problems')
  if (problems.length === 0 && !onAskWhen)
    return <p className='px-2 py-1.5 text-sm text-foreground-muted'>{t('nothing')}</p>
  return (
    <ul className='grid gap-0.5'>
      {problems.map((problem, index) => {
        const { stepKey, field, text } = problem
        const warning = isWarning(problem, tried)
        const step = stepName(stepKey)
        return (
          <li key={`${stepKey}:${field}:${index}`}>
            <button
              type='button'
              disabled={stepKey === null}
              className={entryClassName}
              onClick={() => onPick(problem)}
            >
              {warning ? (
                <IconAlertTriangle
                  aria-label={t('warning')}
                  className='size-4 text-warning'
                />
              ) : (
                <span
                  aria-hidden
                  className='mx-auto size-2 rounded-full border border-foreground-muted'
                />
              )}
              <span className='grid min-w-0 gap-0.5'>
                <span className='text-pretty [overflow-wrap:anywhere]'>{text}</span>
                {step ? <span className='truncate text-xs text-foreground-muted'>{step}</span> : null}
              </span>
              {stepKey === null ? null : (
                <IconChevronRight
                  aria-hidden
                  className='size-4 text-foreground-muted'
                />
              )}
            </button>
          </li>
        )
      })}
      {onTellMe ? (
        <Offer
          Icon={IconBell}
          title={t('tellMe')}
          detail={t('tellMeDetail')}
          onClick={onTellMe}
        />
      ) : null}
      {onAskWhen ? (
        <Offer
          Icon={IconClock}
          title={t('when')}
          detail={t('whenDetail')}
          onClick={onAskWhen}
        />
      ) : null}
    </ul>
  )
}

/** "3 to fill in", or "Ready". Wide screens have it in the toolbar, where it opens a list below itself. */
export const ProblemsButton = ({
  open,
  onOpenChange,
  onPick,
  onTellMe,
  ...list
}: ListProps & { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const t = useTranslations('workflowEditorBlocks.problems')
  const { problems, tried } = list
  const warning = problems.some(problem => isWarning(problem, tried))
  // Picking an entry moves the focus to its field, so the list leaves it alone when it closes.
  const [picked, setPicked] = useState(false)
  const WarningOrCheck = problems.length === 0 ? IconCheck : IconListCheck
  const Icon = warning ? IconAlertTriangle : WarningOrCheck
  return (
    <Popover
      open={open}
      onOpenChange={next => {
        if (next) setPicked(false)
        onOpenChange(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type='button'
          variant='secondary'
          data-toolbar-pill=''
          data-workflow-problems=''
        >
          <Icon
            aria-hidden
            className={cn('size-4', warning && 'text-warning')}
          />
          {problems.length === 0 ? t('ready') : t('count', { count: problems.length })}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align='end'
        aria-label={t('title')}
        finalFocus={picked ? false : undefined}
        className='scrollbar-thin max-h-[min(28rem,var(--available-height))] w-88 max-w-[calc(100vw-2rem)] overflow-y-auto p-2'
      >
        <ProblemList
          {...list}
          onPick={problem => {
            setPicked(true)
            onOpenChange(false)
            onPick(problem)
          }}
          onTellMe={
            onTellMe &&
            (() => {
              setPicked(true)
              onOpenChange(false)
              onTellMe()
            })
          }
        />
      </PopoverContent>
    </Popover>
  )
}

/** The same list on a phone, as a sheet. */
export const ProblemsSheet = ({
  open,
  onOpenChange,
  onPick,
  onTellMe,
  ...list
}: ListProps & { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const t = useTranslations('workflowEditorBlocks.problems')
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <ResponsiveDialogContent drawerClassName='max-h-[80dvh]'>
        <ResponsiveDialogBody>
          <ResponsiveDialogTitle>{t('title')}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription className='sr-only'>{t('description')}</ResponsiveDialogDescription>
          <ProblemList
            {...list}
            onPick={problem => {
              onOpenChange(false)
              onPick(problem)
            }}
            onTellMe={
              onTellMe &&
              (() => {
                onOpenChange(false)
                onTellMe()
              })
            }
          />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

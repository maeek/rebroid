'use client'

import { useId, type DragEvent, type ReactNode } from 'react'
import { IconCheck } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { DataLossMark } from '../shared/data-loss-mark'
import { AutomationCommandIcon, blockIcons } from './automation-command-catalog'
import { STEP_DRAG_TYPE, stepGroupToneClassName } from './step-groups'
import type { StepEntry } from './step-entries'

export type StepRowActions = {
  onPick: (choice: string) => void
  /** Rows can be dragged onto the canvas while this is set. */
  drag?: { onStart?: () => void; onEnd: (choice: string, dropped: boolean) => void }
  /** The step that is being replaced. */
  replaces?: string
}

/** Every row and heading that the arrow keys move between. */
export const stepNavigationAttribute = 'data-step-nav'

function EntryIcon({ entry }: { entry: StepEntry }) {
  const BlockIcon = entry.block && blockIcons[entry.block]
  return (
    <span
      className={cn(
        'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-control',
        stepGroupToneClassName('group' in entry.place ? entry.place.group : 'Manage'),
        entry.unavailable && 'opacity-60'
      )}
    >
      {BlockIcon ? (
        <BlockIcon className='size-4' />
      ) : (
        <AutomationCommandIcon
          uses={entry.choice}
          className='size-4'
        />
      )}
    </span>
  )
}

/** One step to add. One that cannot be used stays in the list and says why. */
export function StepRow({
  entry,
  actions,
  first = false,
  reasonAbove = false,
  clamped
}: {
  entry: StepEntry
  actions: StepRowActions
  /** The one that Enter in the search picks. */
  first?: boolean
  /** The heading already says why none of its steps can be used. */
  reasonAbove?: boolean
  /** Shortens the text in a narrow panel, and has all of it in a tooltip. */
  clamped: boolean
}) {
  const t = useTranslations('managementSteps.picker')
  const aboutId = useId()
  const { onPick, drag, replaces } = actions
  const current = replaces === entry.choice
  const draggable = drag !== undefined && !entry.unavailable
  const line = (entry.unavailable && !reasonAbove ? entry.unavailable : undefined) ?? entry.about
  const row = (
    <button
      type='button'
      {...{ [stepNavigationAttribute]: '' }}
      data-step-choice={entry.choice}
      draggable={draggable}
      aria-label={replaces ? t('replaceWith', { step: entry.title }) : t('add', { step: entry.title })}
      aria-describedby={aboutId}
      aria-disabled={Boolean(entry.unavailable) || undefined}
      aria-current={current || undefined}
      className={cn(
        'flex w-full min-w-0 items-start gap-2.5 rounded-control px-2 py-1.5 text-left transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring touch:min-h-11',
        entry.unavailable ? 'cursor-not-allowed text-foreground-muted' : 'hover:bg-control-hover',
        draggable && 'cursor-grab active:cursor-grabbing',
        first && 'bg-control-hover/60'
      )}
      onDragStart={(event: DragEvent) => {
        event.dataTransfer.setData(STEP_DRAG_TYPE, entry.choice)
        event.dataTransfer.effectAllowed = 'copy'
        drag?.onStart?.()
      }}
      onDragEnd={event => drag?.onEnd(entry.choice, event.dataTransfer.dropEffect !== 'none')}
      onClick={() => {
        if (!entry.unavailable) onPick(entry.choice)
      }}
    >
      <EntryIcon entry={entry} />
      <span className='grid min-w-0 flex-1 gap-0.5 py-0.5'>
        <span className='text-sm text-pretty [overflow-wrap:anywhere]'>{entry.title}</span>
        <span
          id={aboutId}
          className='grid gap-0.5 text-xs text-foreground-muted'
        >
          {line ? <span className={cn('text-pretty', clamped && 'line-clamp-2')}>{line}</span> : null}
          {current ? <span>{t('current')}</span> : null}
          {entry.losesData ? <DataLossMark /> : null}
        </span>
      </span>
      {current ? (
        <IconCheck
          aria-hidden
          className='mt-1.5 size-4 shrink-0 text-foreground-muted'
        />
      ) : null}
    </button>
  )
  if (!clamped) return <li>{row}</li>
  return (
    <li>
      <Tooltip>
        <TooltipTrigger asChild>{row}</TooltipTrigger>
        <TooltipContent
          side='right'
          className='max-w-72'
        >
          <span className='block font-medium'>{entry.title}</span>
          {entry.about ? <span className='block text-pretty'>{entry.about}</span> : null}
          {entry.unavailable ? <span className='mt-1 block text-pretty'>{entry.unavailable}</span> : null}
          {draggable ? <span className='mt-1 block opacity-75'>{t('dragHint')}</span> : null}
        </TooltipContent>
      </Tooltip>
    </li>
  )
}

export const StepRows = ({ children }: { children: ReactNode }) => <ul className='grid gap-0.5'>{children}</ul>

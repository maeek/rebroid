'use client'

import { IconRefreshAlert } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { useCellHint } from '@/shared/ui/data-grid/data-grid-cell-hint'

/**
 * Says that a running machine has saved settings that apply only when it starts again. It is a note to the state and
 * nothing to click, so only its sign has a color. Below a state with a dot, its text starts where the state's does.
 */
export const RestartNeeded = ({ className }: { className?: string }) => {
  const t = useTranslations('machines.machineState')
  const cellHint = useCellHint()
  return (
    <span
      className={cn('inline-flex max-w-full min-w-0 items-center gap-0.5 text-xs', className)}
      {...cellHint(t('restartNeededHint'))}
    >
      <IconRefreshAlert
        aria-hidden
        className='size-3.5 shrink-0 text-info'
      />
      <span className='truncate'>{t('restartNeeded')}</span>
    </span>
  )
}

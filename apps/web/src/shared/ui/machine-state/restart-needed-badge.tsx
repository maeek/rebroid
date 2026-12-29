'use client'

import { IconRefreshAlert } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { useCellHint } from '@/shared/ui/data-grid/data-grid-cell-hint'

/** Marks a running machine whose saved settings apply only when it starts again. */
export const RestartNeededBadge = ({ className }: { className?: string }) => {
  const t = useTranslations('machines.machineState')
  const cellHint = useCellHint()
  return (
    <Badge
      variant='info'
      icon={
        <IconRefreshAlert
          aria-hidden
          className='mr-1 size-3.5 shrink-0'
        />
      }
      className={cn('shrink-0 px-2 whitespace-nowrap', className)}
      {...cellHint(t('restartNeededHint'))}
    >
      {t('restartNeeded')}
    </Badge>
  )
}

import { IconEraser } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

/** Says that a step can delete or overwrite something. Neutral, because nothing is wrong with the step. */
export const DataLossMark = ({ className }: { className?: string }) => {
  const t = useTranslations('managementSteps.picker')
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 text-xs text-foreground-muted', className)}>
      <IconEraser
        aria-hidden
        className='size-3.5'
      />
      {t('losesData')}
    </span>
  )
}

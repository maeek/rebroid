'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import styles from './data-grid-table.module.css'

/**
 * Starts and ends selecting in a narrow list on touch, where checkboxes stay out of the way until then. A long press on
 * a row starts it too. The checkbox in the header selects every row, and the floating bar carries the bulk actions.
 */
export function DataGridTouchSelection({
  selecting,
  disabled,
  onSelect,
  onDone
}: {
  selecting: boolean
  disabled: boolean
  onSelect: () => void
  onDone: () => void
}) {
  const t = useTranslations('sharedUi.dataGrid')
  return (
    <div
      data-slot='data-grid-touch-selection'
      className={styles.touchSelection}
    >
      <Button
        type='button'
        variant='ghost'
        className='h-11 px-3 text-xs font-medium text-primary'
        disabled={disabled}
        onClick={selecting ? onDone : onSelect}
      >
        {selecting ? t('done') : t('select')}
      </Button>
    </div>
  )
}

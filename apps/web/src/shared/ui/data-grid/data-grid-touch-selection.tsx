'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import type { DataGridSelectionState } from './data-grid'

/**
 * On touch, checkboxes stay out of the way until selecting starts, from here or with a long press on a row.
 * While selecting, the bar offers Select all and Done; the floating selection pill carries the bulk actions.
 */
export function DataGridTouchSelection({
  selection,
  selecting,
  selectableIds,
  onSelectingChange
}: {
  selection: DataGridSelectionState
  selecting: boolean
  selectableIds: string[]
  onSelectingChange: (selecting: boolean) => void
}) {
  const t = useTranslations('sharedUi.dataGrid')
  const limit = selection.selectAllLimit ?? selection.maxSelected ?? Infinity
  const allSelected = selectableIds.length > 0 && selectableIds.every(id => selection.selectedIds.has(id))
  const canSelectAll = selectableIds.length > 0 && selectableIds.length <= limit && !allSelected
  return (
    <div
      data-slot='data-grid-touch-selection'
      className='flex min-h-11 items-center justify-end gap-1 px-1'
    >
      {selecting ? (
        <>
          {canSelectAll ? (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              disabled={selection.disabled}
              onClick={() => selection.onSelectedIdsChange(new Set([...selection.selectedIds, ...selectableIds]))}
            >
              {t('selectAll')}
            </Button>
          ) : null}
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={() => {
              selection.onSelectedIdsChange(new Set())
              onSelectingChange(false)
            }}
          >
            {t('done')}
          </Button>
        </>
      ) : (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={selection.disabled || selectableIds.length === 0}
          onClick={() => onSelectingChange(true)}
        >
          {t('select')}
        </Button>
      )}
    </div>
  )
}

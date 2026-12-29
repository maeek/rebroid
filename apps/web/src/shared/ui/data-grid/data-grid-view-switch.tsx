'use client'

import { IconLayoutGrid, IconList } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { DataGridView } from './use-grid-view'

/** Shows a list as a table or as cards. */
export const DataGridViewSwitch = ({
  value,
  disabled,
  onChange
}: {
  value: DataGridView
  disabled?: boolean
  onChange: (view: DataGridView) => void
}) => {
  const t = useTranslations('sharedUi.dataGrid.view')
  const option = (view: DataGridView, Icon: typeof IconList) => ({
    value: view,
    label: (
      <span title={t(view)}>
        <Icon
          aria-hidden
          className='size-4'
        />
        <span className='sr-only'>{t(view)}</span>
      </span>
    )
  })
  return (
    <SegmentedControl
      size='sm'
      aria-label={t('label')}
      // As tall as the other controls of the toolbar; on touch screens the hit area reaches past it, as theirs does.
      // An icon has no text to underline, so high contrast gets an outline instead.
      className="flex-nowrap max-md:hidden [&_[role=radio]]:min-h-7.5 touch:[&_[role=radio]]:relative touch:[&_[role=radio]]:min-w-11 touch:[&_[role=radio]]:after:absolute touch:[&_[role=radio]]:after:inset-x-0 touch:[&_[role=radio]]:after:-inset-y-[7px] touch:[&_[role=radio]]:after:content-[''] forced-colors:[&_[role=radio][data-checked]]:outline-2"
      value={value}
      disabled={disabled}
      options={[option('table', IconList), option('cards', IconLayoutGrid)]}
      onValueChange={onChange}
    />
  )
}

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
      look='view'
      aria-label={t('label')}
      // As tall as the group it stands in; on touch screens the hit area reaches past it, as that of the buttons does.
      // An icon has no text to underline, so high contrast gets an outline instead.
      className="h-(--page-header-control-visual-size) flex-nowrap bg-transparent [&_[role=radio]]:min-h-0 [&_[role=radio]]:min-w-9 [&_[role=radio]]:px-0 touch:[&_[role=radio]]:min-w-11 touch:[&_[role=radio]]:after:absolute touch:[&_[role=radio]]:after:inset-x-0 touch:[&_[role=radio]]:after:-inset-y-2 touch:[&_[role=radio]]:after:content-[''] forced-colors:[&_[role=radio][data-checked]]:outline-2"
      value={value}
      disabled={disabled}
      options={[option('table', IconList), option('cards', IconLayoutGrid)]}
      onValueChange={onChange}
    />
  )
}

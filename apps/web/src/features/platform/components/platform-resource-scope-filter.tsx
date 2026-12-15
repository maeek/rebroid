'use client'

import { useTranslations } from 'next-intl'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'

type PlatformResourceScope = 'managed' | 'all'

export const PlatformResourceScopeFilter = ({
  value,
  onValueChange,
  disabled = false
}: {
  disabled?: boolean
  value: PlatformResourceScope
  onValueChange: (value: PlatformResourceScope) => void
}) => {
  const t = useTranslations('platform.inventory.scope')
  return (
    <Select
      disabled={disabled}
      value={value}
      onValueChange={nextValue => onValueChange(nextValue)}
    >
      <SelectTrigger
        className='w-fit max-w-full'
        aria-label={t('label')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value='managed'>{t('managed')}</SelectItem>
        <SelectItem value='all'>{t('all')}</SelectItem>
      </SelectContent>
    </Select>
  )
}

export const RuntimeInventoryEmptyState = ({
  resource,
  ownership,
  onShowAll
}: {
  resource: 'images' | 'networks' | 'containers' | 'volumes'
  ownership?: PlatformResourceScope
  onShowAll: () => void
}) => {
  const t = useTranslations('platform.inventory.empty')
  const managed = ownership !== 'all'
  return (
    <DataGridEmptyState
      artwork={resource === 'networks' ? 'network' : 'inventory'}
      artworkSize='page'
      title={managed ? t(`${resource}.managedTitle`) : t(`${resource}.allTitle`)}
      description={managed ? t(`${resource}.managedDescription`) : t(`${resource}.allDescription`)}
      actions={managed ? [{ label: t('showAll'), onClick: onShowAll }] : undefined}
    />
  )
}

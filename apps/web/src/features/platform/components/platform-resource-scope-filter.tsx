'use client'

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
}) => (
  <Select
    disabled={disabled}
    value={value}
    onValueChange={nextValue => onValueChange(nextValue)}
  >
    <SelectTrigger
      className='w-fit max-w-full'
      aria-label='Docker inventory scope'
    >
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value='managed'>Rebroid managed</SelectItem>
      <SelectItem value='all'>All Docker resources</SelectItem>
    </SelectContent>
  </Select>
)

export const RuntimeInventoryEmptyState = ({
  resource,
  ownership,
  onShowAll
}: {
  resource: 'images' | 'networks' | 'containers' | 'volumes'
  ownership?: PlatformResourceScope
  onShowAll: () => void
}) => {
  const managed = ownership !== 'all'
  return (
    <DataGridEmptyState
      artwork={resource === 'networks' ? 'network' : 'inventory'}
      artworkSize='page'
      title={managed ? `No Rebroid-managed ${resource}` : `No Docker ${resource}`}
      description={
        managed
          ? `Other Docker ${resource} may be available on this host.`
          : `Docker reported no ${resource} on this host.`
      }
      actions={managed ? [{ label: 'Show all Docker resources', onClick: onShowAll }] : undefined}
    />
  )
}

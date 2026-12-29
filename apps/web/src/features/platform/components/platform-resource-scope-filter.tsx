'use client'

import { useTranslations } from 'next-intl'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import type { DockerHostsRead } from '@/shared/contracts/platform'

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
        <SelectItem value='all'>{t('all')}</SelectItem>
        <SelectItem value='managed'>{t('managed')}</SelectItem>
      </SelectContent>
    </Select>
  )
}

export const RuntimeInventoryEmptyState = ({
  resource,
  ownership,
  grid,
  host,
  onShowAll,
  onShowAllHosts
}: {
  resource: 'images' | 'networks' | 'containers' | 'volumes'
  ownership?: PlatformResourceScope
  grid: DockerHostsRead
  /** Id of the only host the list shows. */
  host?: string
  onShowAll: () => void
  onShowAllHosts: () => void
}) => {
  const t = useTranslations('platform.inventory.empty')
  const tHost = useTranslations('platform.hosts.filteredUnavailable')
  const unavailableHost = grid.unavailableHosts.find(({ id }) => id === host)
  if (unavailableHost) {
    return (
      <DataGridEmptyState
        artwork={resource === 'networks' ? 'network' : 'inventory'}
        artworkSize='page'
        filtered={false}
        title={tHost('title', { host: unavailableHost.name })}
        description={tHost(resource)}
        actions={[{ label: tHost('showAll'), onClick: onShowAllHosts }]}
      />
    )
  }
  const managed = ownership === 'managed'
  const hosts = grid.hosts.length
  return (
    <DataGridEmptyState
      artwork={resource === 'networks' ? 'network' : 'inventory'}
      artworkSize='page'
      title={managed ? t(`${resource}.managedTitle`) : t(`${resource}.allTitle`)}
      description={
        managed ? t(`${resource}.managedDescription`, { hosts }) : t(`${resource}.allDescription`, { hosts })
      }
      actions={managed ? [{ label: t('showAll'), onClick: onShowAll }] : undefined}
    />
  )
}

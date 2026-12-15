'use client'

import { createContext, useContext } from 'react'
import { useTranslations } from 'next-intl'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'
import type { StateArtwork } from '@/shared/ui/state-illustration'

export const DataGridEmptyContext = createContext<{
  hasSearch: boolean
  hasFilters: boolean
  disabled: boolean
  clearSearch: () => void
  clearFilters?: () => void
} | null>(null)

export const DataGridEmptyState = ({
  title,
  description,
  actions,
  artwork,
  artworkSize,
  filtered: filteredOverride,
  onReset,
  headingLevel
}: {
  title?: string
  description?: string
  artwork?: StateArtwork
  artworkSize?: 'page' | 'panel'
  actions?: StateViewAction[]
  filtered?: boolean
  onReset?: () => void
  headingLevel?: 2 | 3
}) => {
  const t = useTranslations('sharedUi.dataGrid.empty')
  const context = useContext(DataGridEmptyContext)
  const filtered = filteredOverride ?? (context?.hasSearch || context?.hasFilters)
  const recovery: StateViewAction[] = []
  if (context && !context.disabled) {
    if (context.hasSearch) recovery.push({ label: t('clearSearch'), onClick: context.clearSearch })
    if (context.hasFilters && context.clearFilters) {
      recovery.push({ label: t('clearFilters'), onClick: context.clearFilters })
    }
  }
  if (onReset && !context?.disabled) recovery.push({ label: t('resetView'), onClick: onReset })
  return (
    <StateView
      scope='grid'
      artwork={filtered ? 'search' : artwork}
      artworkSize={artworkSize}
      headingLevel={headingLevel}
      kind={filtered ? 'no-results' : 'empty'}
      title={filtered ? t('noResultsTitle') : (title ?? t('title'))}
      description={filtered ? t('noResultsDescription') : (description ?? t('description'))}
      actions={filtered ? recovery : actions}
    />
  )
}

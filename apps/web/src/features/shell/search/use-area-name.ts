'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { searchCategoryForArea } from '@/shared/ui/workspace-search/search-context'
import type { WorkspaceSearchItem } from '@/shared/contracts/workspace-search'

/** A workspace result's area, named in the active language. */
export const useAreaName = () => {
  const t = useTranslations('shell.search.categories')
  return useCallback((area: WorkspaceSearchItem['area']) => t(searchCategoryForArea(area)), [t])
}

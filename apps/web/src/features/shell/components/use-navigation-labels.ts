'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { NavigationLabels } from './protected-navigation-config'

/** Page and group names for the navigation config, in the active language. */
export const useNavigationLabels = (): NavigationLabels => {
  const pages = useTranslations('shell.navigation.pages')
  const groups = useTranslations('shell.navigation.groups')
  return useMemo(() => ({ page: key => pages(key), group: key => groups(key) }), [pages, groups])
}

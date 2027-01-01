'use client'

import type { ReactNode } from 'react'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useShellUser } from '@/shared/model/shell-user-context'
import { isPageVisible, type AppPath } from '@/shared/navigation/pages'
import type { ShellUser } from '@/shared/contracts/shell-user'

type IsVisible = (page: AppPath) => boolean
type Draw = (isVisible: IsVisible) => ReactNode

const VisibleToAccount = ({ user, children }: { user: ShellUser; children: Draw }) => {
  const { isFeatureEnabled, isLoading } = useFeatureFlags()
  return children(page => isPageVisible(page, user, feature => isLoading || isFeatureEnabled(feature)))
}

/** Draws links to pages, given which of them the account may open. Without an account, as in a preview, that is all. */
export const VisiblePages = ({ children }: { children: Draw }) => {
  const user = useShellUser()
  return user ? <VisibleToAccount user={user}>{children}</VisibleToAccount> : children(() => true)
}

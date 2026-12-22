'use client'

import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useShellUser } from '@/shared/model/shell-user-context'
import { appPage, isPageVisible, isResourcePage, pageAncestors, type AppPath } from '@/shared/navigation/pages'
import { PageBreadcrumbs, type PageBreadcrumbItem } from './page-breadcrumbs'
import type { ShellUser } from '@/shared/contracts/shell-user'
import type { Route } from 'next'

export type PageTrailProps = {
  /** The route pattern of the page shown. */
  page: AppPath
  /** The name of the machine, network or other resource the address points at; its page's own name until it is known. */
  resource?: ReactNode
  /** The name of the resource above that one, where the address names two. */
  parentResource?: ReactNode
  /** One more crumb, for a view of the page that has no address of its own. */
  detail?: ReactNode
  className?: string
  currentContent?: ReactNode
}

const Trail = ({
  page,
  resource,
  parentResource,
  detail,
  isVisible,
  ...props
}: PageTrailProps & { isVisible?: (page: AppPath) => boolean }) => {
  const t = useTranslations('shell.navigation.pages')
  const pathname = usePathname()
  const pages = [...pageAncestors(page).map(({ path }) => path), page]
  const items = pages
    .filter(path => path === page || !isVisible || isVisible(path))
    .map<PageBreadcrumbItem>(path => {
      const name = path !== page && isResourcePage(page) ? parentResource : resource
      return {
        label: (isResourcePage(path) && name) || t(appPage(path).title),
        // A page above this one shares its parameters, so its address is the start of the current one.
        href: (path.includes('[') ? pathname.split('/').slice(0, path.split('/').length).join('/') : path) as Route
      }
    })
  if (detail) items.push({ label: detail })
  return (
    <PageBreadcrumbs
      items={items}
      {...props}
    />
  )
}

const AccountTrail = ({ user, ...props }: PageTrailProps & { user: ShellUser }) => {
  const { isFeatureEnabled, isLoading } = useFeatureFlags()
  return (
    <Trail
      {...props}
      isVisible={page => isPageVisible(page, user, feature => isLoading || isFeatureEnabled(feature))}
    />
  )
}

/** The way from the console's pages down to this one, linking only to pages the account may open. */
export const PageTrail = (props: PageTrailProps) => {
  const user = useShellUser()
  return user ? (
    <AccountTrail
      {...props}
      user={user}
    />
  ) : (
    <Trail {...props} />
  )
}

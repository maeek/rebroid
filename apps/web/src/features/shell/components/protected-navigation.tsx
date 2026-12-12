'use client'

import { useEffect } from 'react'
import { IconCalendarTime, IconHistory, IconLayoutDashboard, IconSchema } from '@tabler/icons-react'
import { usePathname } from 'next/navigation'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import {
  openUntouchedNavigationGroup,
  setNavigationGroupExpanded,
  useNavigationExpansion
} from './navigation-expansion'
import { NavigationRail } from './navigation-rail-group'
import {
  administrationSections,
  adminDestinationActive,
  isNavigationDestinationActive,
  variantStyles,
  workspaceDestinations,
  type NavigationItem,
  type NavigationVariant
} from './protected-navigation-config'
import { NavLink, NestedNavigationMenu, SectionHeader } from './protected-navigation-parts'
import { RecentAppLink } from './recent-app-link'
import type { ShellNavigationHandler } from './shell-navigation-handler'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { ShellUser } from '@/shared/contracts/shell-user'

export type RecentAppsQuery = { data?: RecentApp[]; mutate: () => Promise<RecentApp[] | undefined> }

export function ProtectedNavigation({
  variant,
  initialUser,
  recentAppsQuery,
  onNavigate,
  onClose
}: {
  variant: NavigationVariant
  initialUser: ShellUser
  recentAppsQuery?: RecentAppsQuery
  onNavigate?: ShellNavigationHandler
  onClose?: () => void
}) {
  const pathname = usePathname()
  const { isFeatureEnabled } = useFeatureFlags()
  const expanded = useNavigationExpansion()
  const items = workspaceDestinations(initialUser, isFeatureEnabled('feature.workflows'))
  const groups = administrationSections(initialUser, isFeatureEnabled).map(group => ({
    ...group,
    items: group.items.filter(item => item.href !== group.href && item.href !== '/platform')
  }))
  const workflow = items.find(item => item.name === 'Workflows')
  const admin = items.find(item => item.name === 'Administration')
  const active = (href: string) => adminDestinationActive(pathname, href)
  const activeGroup = groups.find(group => group.items.some(item => active(item.href)))?.label
  // The group that opened for the current page stays open after the person moves on.
  useEffect(() => {
    if (activeGroup) openUntouchedNavigationGroup(activeGroup)
  }, [activeGroup])
  const styles = variantStyles[variant]
  const link = (item: NavigationItem, selected = active(item.href)) => (
    <NavLink
      key={item.href}
      href={item.href}
      label={item.name}
      Icon={item.Icon}
      healthId={item.healthId}
      shortcut={item.shortcut}
      isActive={selected}
      variant={variant}
      onNavigate={onNavigate}
    />
  )
  const triggerPaths = ['/automations/triggers', '/automations/webhooks']
  const allTriggers = triggerPaths.some(path => isNavigationDestinationActive(pathname, path))
  const allRuns = isNavigationDestinationActive(pathname, '/automations/runs')
  const enrollment = isFeatureEnabled('feature.external-devices') && initialUser.canEnrollExternalDevices
  return (
    <div className={styles.root}>
      {initialUser.isPlatformAdmin && (
        <ul className={styles.list}>{link({ name: 'Overview', href: '/platform', Icon: IconLayoutDashboard })}</ul>
      )}
      <SectionHeader
        title='Devices'
        variant={variant}
        actionHref={initialUser.canCreateApp || enrollment ? '/devices/new' : undefined}
        actionLabel='Add device'
        onNavigate={onNavigate}
      />
      <ul className={styles.list}>
        {link({ ...items[0], name: 'All devices' }, pathname === '/devices')}
        {recentAppsQuery?.data
          ?.filter(app => !app.connectionHref || isFeatureEnabled('feature.external-devices'))
          .map(app => (
            <RecentAppLink
              key={app.href ?? app.id}
              app={app}
              variant={variant}
              isActive={pathname === (app.href ?? appResourceHref(app.id))}
              onNavigate={onNavigate}
              onClose={onClose}
              onStarted={() => void recentAppsQuery.mutate()}
            />
          ))}
        {items.filter(item => item.href === '/apks').map(item => link(item))}
      </ul>
      {workflow && (
        <>
          <SectionHeader
            title='Automations'
            variant={variant}
          />
          <ul className={styles.list}>
            {workflow.href === '/automations' ? (
              <>
                {link(
                  { ...workflow, shortcut: { label: 'Create workflow', href: '/automations/create' } },
                  isNavigationDestinationActive(pathname, '/automations') && !allTriggers && !allRuns
                )}
                {link({ name: 'All triggers', href: '/automations/triggers', Icon: IconCalendarTime }, allTriggers)}
                {link({ name: 'Run history', href: '/automations/runs', Icon: IconHistory }, allRuns)}
              </>
            ) : (
              link({ name: 'Active runs', href: workflow.href, Icon: IconSchema }, allRuns)
            )}
          </ul>
        </>
      )}
      {admin && (
        <>
          <SectionHeader
            title='Administration'
            variant={variant}
          />
          {variant === 'rail' ? (
            <NavigationRail
              entries={groups}
              isActivePath={active}
            />
          ) : (
            <ul
              className={styles.list}
              aria-label='Administration sections'
            >
              {groups.map(group => {
                const isOpen = expanded[group.label] ?? group.items.some(item => active(item.href))
                if (!initialUser.isPlatformAdmin) return group.items.map(item => link(item))
                return (
                  <NestedNavigationMenu
                    key={group.label}
                    {...group}
                    variant={variant}
                    isOpen={isOpen}
                    isActivePath={active}
                    onNavigate={onNavigate}
                    onToggle={() => setNavigationGroupExpanded(group.label, !isOpen)}
                  />
                )
              })}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

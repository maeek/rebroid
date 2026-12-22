'use client'

import { useEffect } from 'react'
import { IconCalendarTime, IconHistory, IconLayoutDashboard, IconSchema } from '@tabler/icons-react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { addDeviceAction } from '@/shared/model/applications/add-device-action'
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
  isRecentAppVisible,
  adminDestinationActive,
  isNavigationDestinationActive,
  variantStyles,
  workspaceDestinations,
  type NavigationItem,
  type NavigationVariant
} from './protected-navigation-config'
import { NavLink, NestedNavigationMenu, SectionHeader } from './protected-navigation-parts'
import { RecentAppLink } from './recent-app-link'
import { useNavigationLabels } from './use-navigation-labels'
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
  const t = useTranslations('shell.navigation')
  const labels = useNavigationLabels()
  const pathname = usePathname()
  const { isFeatureEnabled } = useFeatureFlags()
  const expanded = useNavigationExpansion()
  const items = workspaceDestinations(initialUser, isFeatureEnabled('feature.workflows'), labels)
  const groups = administrationSections(initialUser, isFeatureEnabled, labels).map(group => ({
    ...group,
    items: group.items.filter(item => item.href !== group.href && item.href !== '/platform')
  }))
  const workflow = items.find(item => item.href.startsWith('/automations'))
  const admin = items.find(item => item.administration)
  const active = (href: string) => adminDestinationActive(pathname, href)
  const activeGroup = groups.find(group => group.items.some(item => active(item.href)))?.id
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
        <ul className={styles.list}>
          {link({ name: labels.page('overview'), href: '/platform', Icon: IconLayoutDashboard })}
        </ul>
      )}
      <SectionHeader
        title={t('sections.machines')}
        variant={variant}
        actionHref={
          addDeviceAction(
            isFeatureEnabled('feature.android') && Boolean(initialUser.canCreateApp),
            Boolean(enrollment),
            isFeatureEnabled('feature.virtual-machines') && Boolean(initialUser.canCreateVirtualMachines)
          )?.href
        }
        actionLabel={t('addMachine')}
        onNavigate={onNavigate}
      />
      <ul className={styles.list}>
        {items
          .filter(item => item.href === '/machines')
          .map(item => link({ ...item, name: labels.page('allMachines') }, pathname === '/machines'))}
        {recentAppsQuery?.data
          ?.filter(app => isRecentAppVisible(app, isFeatureEnabled))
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
        {items.filter(item => item.href === '/registry').map(item => link(item))}
      </ul>
      {workflow && (
        <>
          <SectionHeader
            title={t('sections.automations')}
            variant={variant}
          />
          <ul className={styles.list}>
            {workflow.href === '/automations' ? (
              <>
                {link(
                  { ...workflow, shortcut: { label: t('createWorkflow'), href: '/automations/create' } },
                  isNavigationDestinationActive(pathname, '/automations') && !allTriggers && !allRuns
                )}
                {link(
                  { name: labels.page('allTriggers'), href: '/automations/triggers', Icon: IconCalendarTime },
                  allTriggers
                )}
                {link({ name: labels.page('runHistory'), href: '/automations/runs', Icon: IconHistory }, allRuns)}
              </>
            ) : (
              link({ name: labels.page('activeRuns'), href: workflow.href, Icon: IconSchema }, allRuns)
            )}
          </ul>
        </>
      )}
      {admin && (
        <>
          <SectionHeader
            title={t('sections.administration')}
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
              aria-label={t('administrationSections')}
            >
              {groups.map(group => {
                const isOpen = expanded[group.id] ?? group.items.some(item => active(item.href))
                if (!initialUser.isPlatformAdmin) return group.items.map(item => link(item))
                return (
                  <NestedNavigationMenu
                    key={group.id}
                    {...group}
                    variant={variant}
                    isOpen={isOpen}
                    isActivePath={active}
                    onNavigate={onNavigate}
                    onToggle={() => setNavigationGroupExpanded(group.id, !isOpen)}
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

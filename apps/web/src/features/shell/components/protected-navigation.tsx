'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { enabledKinds, newMachineDestination } from '@/shared/model/machines/machine-kinds'
import {
  activeNavigationHref,
  areaNavigation,
  isAt,
  navigationGroups,
  type NavigationPage
} from '@/shared/navigation/navigation'
import { pagePath } from '@/shared/navigation/path'
import {
  openUntouchedNavigationGroup,
  setNavigationGroupExpanded,
  useNavigationExpansion
} from './navigation-expansion'
import { NavigationRail } from './navigation-rail-group'
import {
  isRecentAppVisible,
  variantStyles,
  type NavigationItem,
  type NavigationVariant
} from './protected-navigation-config'
import { NavLink, NestedNavigationMenu, SectionHeader } from './protected-navigation-parts'
import { RecentAppLink } from './recent-app-link'
import type { ShellNavigationHandler } from './shell-navigation-handler'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { ShellUser } from '@/shared/contracts/shell-user'
import type { Route } from 'next'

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
  const pageName = useTranslations('shell.navigation.pages')
  const groupName = useTranslations('shell.navigation.groups')
  const pathname = usePathname()
  const { isFeatureEnabled } = useFeatureFlags()
  const expanded = useNavigationExpansion()
  const named = ({ title, ...page }: NavigationPage): NavigationItem => ({ ...page, name: pageName(title) })
  const machines = areaNavigation('/machines', initialUser, isFeatureEnabled).map(named)
  const registry = (['/registry/apks', '/registry/templates'] as const)
    .flatMap(path => areaNavigation(path, initialUser, isFeatureEnabled))
    .map(named)
  const automations = areaNavigation('/automations/workflows', initialUser, isFeatureEnabled)
    .map(named)
    .map(item =>
      item.href === pagePath('/automations/workflows')
        ? { ...item, shortcut: { label: t('createWorkflow'), href: pagePath('/automations/workflows/new') } }
        : item
    )
  const administration = areaNavigation('/admin', initialUser, isFeatureEnabled).map(named)
  const groups = navigationGroups(initialUser, isFeatureEnabled).map(group => ({
    ...group,
    label: groupName(group.id),
    items: group.items.map(named)
  }))
  const recentMachines = recentAppsQuery?.data
    ?.filter(app => isRecentAppVisible(app, isFeatureEnabled))
    .map(app => ({ app, isActive: isAt(pathname, app.href ?? appResourceHref(app.id)) }))
  const activeHref = activeNavigationHref(pathname, [
    // A machine with an entry of its own is current there instead.
    ...(recentMachines?.some(machine => machine.isActive) ? [] : machines.map(item => item.href)),
    ...[...registry, ...automations, ...administration].map(item => item.href),
    ...groups.flatMap(group => [...(group.href ? [group.href] : []), ...group.items.map(item => item.href)])
  ])
  const active = (href: Route) => href === activeHref
  const activeGroup = groups.find(
    group => (group.href && active(group.href)) || group.items.some(item => active(item.href))
  )?.id
  // The group that opened for the current page stays open after the person moves on.
  useEffect(() => {
    if (activeGroup) openUntouchedNavigationGroup(activeGroup)
  }, [activeGroup])
  const styles = variantStyles[variant]
  const link = (item: NavigationItem) => (
    <NavLink
      key={item.href}
      href={item.href}
      label={item.name}
      Icon={item.Icon}
      healthId={item.healthId}
      shortcut={item.shortcut}
      isActive={active(item.href)}
      variant={variant}
      onNavigate={onNavigate}
    />
  )
  return (
    <div className={styles.root}>
      {administration.length > 0 && <ul className={styles.list}>{administration.map(link)}</ul>}
      <SectionHeader
        title={t('sections.machines')}
        variant={variant}
        actionHref={
          newMachineDestination(enabledKinds(initialUser.permittedKinds ?? [], isFeatureEnabled)) ?? undefined
        }
        actionLabel={t('addMachine')}
        onNavigate={onNavigate}
      />
      <ul className={styles.list}>
        {machines.map(link)}
        {recentMachines?.map(({ app, isActive }) => (
          <RecentAppLink
            key={app.href ?? app.id}
            app={app}
            variant={variant}
            isActive={isActive}
            onNavigate={onNavigate}
            onClose={onClose}
            onStarted={() => void recentAppsQuery?.mutate()}
          />
        ))}
      </ul>
      {registry.length > 0 && (
        <>
          <SectionHeader
            title={t('sections.registry')}
            variant={variant}
          />
          <ul className={styles.list}>{registry.map(link)}</ul>
        </>
      )}
      {automations.length > 0 && (
        <>
          <SectionHeader
            title={t('sections.automations')}
            variant={variant}
          />
          <ul className={styles.list}>{automations.map(link)}</ul>
        </>
      )}
      {groups.length > 0 && (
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
                const isOpen = expanded[group.id] ?? group.id === activeGroup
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

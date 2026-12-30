'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { onRecentAppsUpdated, recentAppsQueryName } from '@/shared/model/recent-apps/recent-apps'
import { sidebarCollapsedCookie } from '@/shared/model/settings/sidebar-preference'
import { WorkspaceSearchDock } from '@/shared/ui/workspace-search/header-slot'
import { ReleaseNoticeProvider } from '../release-notice/release-notice-context'
import { MobileNavigation } from './mobile-navigation'
import { PlatformHealthProvider } from './platform-health-context'
import { RestoreInProgressNotice } from './restore-in-progress-notice'
import Sidebar from './sidebar'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { ShellUser } from '@/shared/contracts/shell-user'

const saveSidebarCollapsed = (collapsed: boolean) => {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${sidebarCollapsedCookie}=${collapsed}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
}

export const ProtectedShell = ({
  children,
  shortcuts,
  user,
  initialSidebarCollapsed = false,
  initialRecentApps,
  pollNavigation = true
}: {
  children: ReactNode
  shortcuts?: ReactNode
  user: ShellUser
  initialSidebarCollapsed?: boolean
  /** Rendered with the page so the navigation's device list does not push the sections below it on load. */
  initialRecentApps?: RecentApp[]
  pollNavigation?: boolean
}) => {
  const t = useTranslations('shell')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(initialSidebarCollapsed)
  const [animateSidebar, setAnimateSidebar] = useState(false)
  const isDesktop = useDesktopViewport()
  const { meta, refetchInterval } = useLiveQueryOptions(['devices', 'virtual-machines', 'container-workspaces'], 5_000)
  const recentAppsQuery = usePollingQuery<RecentApp[]>(
    recentAppsQueryName,
    () => getBff<RecentApp[]>('/api/bff/shell/recent-devices'),
    {
      enabled: pollNavigation,
      initialData: initialRecentApps,
      // On a small screen the list is in a menu, which reads it when it opens.
      ...(isDesktop === true && { meta, intervalMs: refetchInterval || null })
    }
  )
  const { mutate: refreshRecentApps } = recentAppsQuery

  useEffect(() => {
    if (!pollNavigation) return
    return onRecentAppsUpdated(() => void refreshRecentApps({ restart: true }))
  }, [pollNavigation, refreshRecentApps])

  const toggleSidebar = () => {
    const next = !sidebarCollapsed
    setAnimateSidebar(true)
    setSidebarCollapsed(next)
    saveSidebarCollapsed(next)
  }

  const navigation = (
    <>
      <Sidebar
        initialUser={user}
        collapsed={sidebarCollapsed}
        recentAppsQuery={recentAppsQuery}
        onToggle={toggleSidebar}
      />
      <MobileNavigation
        shortcuts={isDesktop === false ? shortcuts : undefined}
        shortcutsPending={isDesktop === null && Boolean(shortcuts)}
        user={user}
        pollNavigation={pollNavigation}
        recentAppsQuery={recentAppsQuery}
        isDesktop={isDesktop === true}
      />
    </>
  )

  const shell = (
    <div
      data-slot='protected-shell'
      data-sidebar-collapsed={sidebarCollapsed}
      data-sidebar-motion={animateSidebar}
      className='main-layout relative flex flex-col pt-(--console-top-inset) pb-(--console-bottom-inset) [--shell-sidebar-duration:0ms] data-[sidebar-motion=true]:[--shell-sidebar-duration:220ms] [--shell-sidebar-inset:0.5rem] [--shell-sidebar-offset:calc(var(--shell-sidebar-width)+var(--shell-sidebar-inset))] [--shell-sidebar-width:18rem] data-[sidebar-collapsed=true]:[--shell-sidebar-width:4rem]'
    >
      <a
        href='#main-content'
        className='sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-control focus:bg-surface-editor focus:px-4 focus:py-2 focus:text-primary focus:outline-2 focus:outline-ring'
      >
        {t('skipToContent')}
      </a>
      {navigation}
      {isDesktop !== false ? shortcuts : null}
      <main
        id='main-content'
        tabIndex={-1}
        className='w-full min-w-0 flex-1 scroll-mt-(--console-top-inset) lg:pl-[var(--shell-sidebar-offset)] lg:transition-[padding-left] lg:duration-[var(--shell-sidebar-duration)] lg:ease-out lg:motion-reduce:transition-none'
      >
        <div className='relative mx-auto flex w-full max-w-[120rem] flex-col'>
          <RestoreInProgressNotice polling={pollNavigation} />
          <WorkspaceSearchDock>{children}</WorkspaceSearchDock>
        </div>
      </main>
    </div>
  )
  return user.isPlatformAdmin ? (
    <PlatformHealthProvider polling={pollNavigation && isDesktop !== null}>
      <ReleaseNoticeProvider polling={pollNavigation}>{shell}</ReleaseNoticeProvider>
    </PlatformHealthProvider>
  ) : (
    shell
  )
}

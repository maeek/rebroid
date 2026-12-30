import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { TooltipProvider } from '@/components/ui/tooltip'
import { PinnedViewerProvider } from '@/features/applications/viewer/mini-player/pinned-viewer-provider'
import { AlertWatch } from '@/features/shell/alert-watch'
import { ProtectedShell } from '@/features/shell/components/protected-shell'
import { LocaleSuggestion } from '@/features/shell/locale-suggestion/locale-suggestion'
import { NotificationPanel } from '@/features/shell/notification-center/center-panel'
import { ConsoleWorkflowShortcuts } from '@/features/shortcuts/workflow-shortcuts'
import { polledBudgetMs, settleWithin } from '@/lib/async/settle-within'
import { getCurrentUser } from '@/server/auth/authorization'
import { toShellUser } from '@/server/auth/shell-user'
import { listVisibleRecentApps } from '@/server/recent-apps/service'
import { cardLists, gridCardsCookie, isShownAsCards } from '@/shared/model/settings/grid-view-preference'
import { GridViewsProvider } from '@/shared/model/settings/grid-views-context'
import {
  parseSidebarCollapsed,
  shortcutsCollapsedCookie,
  sidebarCollapsedCookie
} from '@/shared/model/settings/sidebar-preference'

export default async function FilesLayout({ children }: { children: React.ReactNode }) {
  const [user, requestCookies, initialRecentApps] = await Promise.all([
    getCurrentUser(),
    cookies(),
    // In the first paint the device list does not push the sections below it. The navigation polls for it anyway, so
    // a slow answer is simply left to that.
    settleWithin(listVisibleRecentApps(), polledBudgetMs)
  ])
  const initialSidebarCollapsed = parseSidebarCollapsed(requestCookies.get(sidebarCollapsedCookie)?.value)

  return (
    <TooltipProvider>
      <PinnedViewerProvider>
        <ProtectedShell
          user={toShellUser(user)}
          shortcuts={
            <Suspense fallback={null}>
              <ConsoleWorkflowShortcuts
                initialCollapsed={parseSidebarCollapsed(requestCookies.get(shortcutsCollapsedCookie)?.value)}
              />
            </Suspense>
          }
          initialSidebarCollapsed={initialSidebarCollapsed}
          initialRecentApps={initialRecentApps?.value}
        >
          <GridViewsProvider
            initial={cardLists.filter(list => isShownAsCards(requestCookies.get(gridCardsCookie(list))?.value))}
          >
            {children}
          </GridViewsProvider>
        </ProtectedShell>
        {user.isPlatformAdmin ? <AlertWatch /> : null}
        <NotificationPanel withJobs={user.isPlatformAdmin} />
        {/* The viewer and the forced password change live outside this layout, so the suggestion never covers them. */}
        <LocaleSuggestion
          userId={user.id}
          localeSource={user.localeSource}
          inForcedPasswordChange={user.passwordChangeRequired}
        />
      </PinnedViewerProvider>
    </TooltipProvider>
  )
}

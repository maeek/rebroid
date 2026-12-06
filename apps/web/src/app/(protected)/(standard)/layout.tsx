import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { TooltipProvider } from '@/components/ui/tooltip'
import { PinnedViewerProvider } from '@/features/applications/viewer/mini-player/pinned-viewer-provider'
import { ProtectedShell } from '@/features/shell/components/protected-shell'
import { ConsoleWorkflowShortcuts } from '@/features/shortcuts/workflow-shortcuts'
import { getCurrentUser } from '@/server/auth/authorization'
import { toShellUser } from '@/server/auth/shell-user'
import {
  parseSidebarCollapsed,
  shortcutsCollapsedCookie,
  sidebarCollapsedCookie
} from '@/shared/model/settings/sidebar-preference'

export default async function FilesLayout({ children }: { children: React.ReactNode }) {
  const [user, requestCookies] = await Promise.all([getCurrentUser(), cookies()])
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
        >
          {children}
        </ProtectedShell>
      </PinnedViewerProvider>
    </TooltipProvider>
  )
}

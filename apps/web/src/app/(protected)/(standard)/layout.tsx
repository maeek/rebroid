import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { TooltipProvider } from '@/components/ui/tooltip'
import { PinnedViewerProvider } from '@/features/applications/viewer/mini-player/pinned-viewer-provider'
import { ProtectedShell } from '@/features/shell/components/protected-shell'
import { ConsoleWorkflowShortcuts } from '@/features/shortcuts/workflow-shortcuts'
import { getCurrentUser } from '@/server/auth/authorization'
import {
  parseSidebarCollapsed,
  shortcutsCollapsedCookie,
  sidebarCollapsedCookie
} from '@/shared/model/settings/sidebar-preference'
import { hasPermission } from '@/shared/permissions/permissions'

export default async function FilesLayout({ children }: { children: React.ReactNode }) {
  const [user, requestCookies] = await Promise.all([getCurrentUser(), cookies()])
  const initialSidebarCollapsed = parseSidebarCollapsed(requestCookies.get(sidebarCollapsedCookie)?.value)

  return (
    <TooltipProvider>
      <PinnedViewerProvider>
        <ProtectedShell
          user={{
            name: user.name,
            avatarDataUrl: user.avatarDataUrl,
            isPlatformAdmin: user.isPlatformAdmin,
            canCreateApp: hasPermission(user.effectivePermissions, 'applications:create'),
            canManageWorkflows: hasPermission(user.effectivePermissions, 'automations:manage'),
            canUseExternalDevices: hasPermission(user.effectivePermissions, 'devices:use-external'),
            canEnrollExternalDevices: hasPermission(user.effectivePermissions, 'devices:enroll-external'),
            canReviewApks: hasPermission(user.effectivePermissions, 'apks:review')
          }}
          shortcuts={
            hasPermission(user.effectivePermissions, 'automations:run') && (
              <Suspense fallback={null}>
                <ConsoleWorkflowShortcuts
                  initialCollapsed={parseSidebarCollapsed(requestCookies.get(shortcutsCollapsedCookie)?.value)}
                />
              </Suspense>
            )
          }
          initialSidebarCollapsed={initialSidebarCollapsed}
        >
          {children}
        </ProtectedShell>
      </PinnedViewerProvider>
    </TooltipProvider>
  )
}

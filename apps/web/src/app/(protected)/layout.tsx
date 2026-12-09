import type { ReactNode } from 'react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { ConnectDeviceProvider } from '@/features/applications/connect-device/connect-device-dialog'
import { SessionStatusMonitor } from '@/features/auth/session-status-monitor'
import { WorkspaceSearchProvider } from '@/features/shell/search/workspace-search-provider'
import { getAuthenticatedUser } from '@/server/auth/authorization'
import { passwordChangeRedirectPath } from '@/server/auth/password-change-routing'
import { toShellUser } from '@/server/auth/shell-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  await connection()
  const [user, requestHeaders] = await Promise.all([getAuthenticatedUser(), headers()])
  const pathname = requestHeaders.get('x-pathname') ?? ''
  const redirectPath = passwordChangeRedirectPath({
    passwordChangeRequired: user.passwordChangeRequired,
    pathname,
    returnTo: requestHeaders.get('x-console-return-to')
  })

  if (redirectPath) {
    redirect(redirectPath)
  }

  return (
    <FeatureFlagsProvider pendingManifest={user.passwordChangeRequired ? undefined : loadFeatureFlags()}>
      <SessionStatusMonitor />
      {user.passwordChangeRequired ? (
        children
      ) : (
        <WorkspaceSearchProvider
          key={user.id + '-' + user.sessionVersion}
          user={toShellUser(user)}
        >
          <ConnectDeviceProvider>{children}</ConnectDeviceProvider>
        </WorkspaceSearchProvider>
      )}
    </FeatureFlagsProvider>
  )
}

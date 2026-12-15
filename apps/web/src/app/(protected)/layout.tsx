import type { ReactNode } from 'react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { ConnectDeviceProvider } from '@/features/applications/connect-device/connect-device-dialog'
import { SessionStatusMonitor } from '@/features/auth/session-status-monitor'
import { WorkspaceSearchProvider } from '@/features/shell/search/workspace-search-provider'
import { firstPaintBudgetMs, settleWithin } from '@/lib/async/settle-within'
import { mfaSetupRequired } from '@/server/auth/account-policy'
import { getAuthenticatedUser } from '@/server/auth/authorization'
import { passwordChangeRedirectPath } from '@/server/auth/password-change-routing'
import { toShellUser } from '@/server/auth/shell-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { mfaSetupPath } from '@/shared/model/auth-return-path'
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
  if (!user.passwordChangeRequired && mfaSetupRequired(user)) {
    redirect(mfaSetupPath)
  }

  // Flag-gated navigation and controls belong in the first paint, or they push the layout around when the flags
  // arrive. A slow orchestrator must not hold the page, though: past the budget the manifest streams in instead.
  const pendingManifest = user.passwordChangeRequired ? undefined : loadFeatureFlags()
  const settled = pendingManifest && (await settleWithin(pendingManifest, firstPaintBudgetMs))

  return (
    <FeatureFlagsProvider
      manifest={settled?.value ?? null}
      pendingManifest={settled ? undefined : pendingManifest}
    >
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

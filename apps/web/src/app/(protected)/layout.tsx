import type { ReactNode } from 'react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { ConnectDeviceProvider } from '@/features/applications/connect-device/connect-device-dialog'
import { SessionStatusMonitor } from '@/features/auth/session-status-monitor'
import { FeatureChangeRefresh } from '@/features/shell/feature-change-refresh'
import { WorkspaceSearchProvider } from '@/features/shell/search/workspace-search-provider'
import { firstPaintBudgetMs, settleWithin } from '@/lib/async/settle-within'
import { mfaSetupRequired } from '@/server/auth/account-policy'
import { getAuthenticatedUser } from '@/server/auth/authorization'
import { passwordChangeRedirectPath } from '@/server/auth/password-change-routing'
import { toShellUser } from '@/server/auth/shell-user'
import { usageSetupRedirectPath } from '@/server/auth/usage-setup-routing'
import { findSetupAdministrator } from '@/server/backups/setup-administrator'
import { loadFeatureFlags, loadUsageSetupPending } from '@/server/orchestrator/features'
import { readShellHosts } from '@/server/orchestrator/virtual-machines/shell-hosts'
import { isFirstSetupPath, mfaSetupPath } from '@/shared/model/auth-return-path'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { HostColorsProvider } from '@/shared/model/hosts/host-colors-context'
import { LiveEventsProvider } from '@/shared/model/live/live-events-provider'
import { ShellUserProvider } from '@/shared/model/shell-user-context'
import { BusyMachinesProvider } from '@/shared/model/workflows/busy-machines'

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
  const mfaRequired = !user.passwordChangeRequired && mfaSetupRequired(user)
  if (mfaRequired) {
    redirect(mfaSetupPath)
  }
  // Only the initial administrator ever sees the usage setup, so nobody else waits on the setup check.
  const setupAdministrator = user.isPlatformAdmin && !user.passwordChangeRequired && (await findSetupAdministrator())
  const usageSetupRedirect = usageSetupRedirectPath({
    passwordChangeRequired: user.passwordChangeRequired,
    mfaSetupRequired: mfaRequired,
    setupAdministrator: Boolean(setupAdministrator),
    usageSetupPending: setupAdministrator ? await loadUsageSetupPending() : false,
    pathname
  })
  if (usageSetupRedirect) {
    redirect(usageSetupRedirect)
  }
  const setupScreen = user.passwordChangeRequired || isFirstSetupPath(pathname)

  // Flag-gated navigation and controls belong in the first paint, or they push the layout around when the flags
  // arrive. A slow orchestrator must not hold the page, though: past the budget the manifest streams in instead.
  const pendingManifest = user.passwordChangeRequired ? undefined : loadFeatureFlags()
  const [settled, hosts] = await Promise.all([
    pendingManifest && settleWithin(pendingManifest, firstPaintBudgetMs),
    user.passwordChangeRequired ? undefined : settleWithin(readShellHosts(user), firstPaintBudgetMs)
  ])

  return (
    <FeatureFlagsProvider
      manifest={settled?.value ?? null}
      pendingManifest={settled ? undefined : pendingManifest}
    >
      <LiveEventsProvider enabled={!setupScreen}>
        <SessionStatusMonitor />
        <FeatureChangeRefresh />
        {setupScreen ? (
          children
        ) : (
          <BusyMachinesProvider>
            <WorkspaceSearchProvider
              key={user.id + '-' + user.sessionVersion}
              user={toShellUser(user)}
            >
              <ShellUserProvider user={toShellUser(user)}>
                <HostColorsProvider {...(hosts?.value ?? { colors: {} })}>
                  <ConnectDeviceProvider>{children}</ConnectDeviceProvider>
                </HostColorsProvider>
              </ShellUserProvider>
            </WorkspaceSearchProvider>
          </BusyMachinesProvider>
        )}
      </LiveEventsProvider>
    </FeatureFlagsProvider>
  )
}

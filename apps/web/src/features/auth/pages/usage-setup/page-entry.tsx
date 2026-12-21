import { redirect } from 'next/navigation'
import { AuthPage } from '@/features/auth/components/auth-page'
import { landingPath } from '@/lib/navigation/landing-path'
import { getAuthenticatedUser } from '@/server/auth/authorization'
import { findSetupAdministrator } from '@/server/backups/setup-administrator'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { UsageSetupPageClient } from './page-client'

export const UsageSetupPageEntry = async () => {
  const [user, administrator] = await Promise.all([getAuthenticatedUser(), findSetupAdministrator()])
  if (!administrator) redirect(landingPath)
  const setup = await orchestratorSettingsClient.getUsageSetup()
  if (setup.status === 'done') redirect(landingPath)

  return (
    <AuthPage>
      <UsageSetupPageClient
        setup={setup}
        displayName={user.name || user.username}
      />
    </AuthPage>
  )
}

export const UsageSetupPageLoadingEntry = () => (
  <AuthPage>
    <UsageSetupPageClient loading />
  </AuthPage>
)

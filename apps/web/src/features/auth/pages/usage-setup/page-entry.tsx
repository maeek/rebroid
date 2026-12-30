import { redirect } from 'next/navigation'
import { AuthPage } from '@/features/auth/components/auth-page'
import { getAuthenticatedUser } from '@/server/auth/authorization'
import { findSetupAdministrator } from '@/server/backups/setup-administrator'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { pagePath } from '@/shared/navigation/path'
import { UsageSetupPageClient } from './page-client'

export const UsageSetupPageEntry = async () => {
  const [user, administrator] = await Promise.all([getAuthenticatedUser(), findSetupAdministrator()])
  if (!administrator) redirect(pagePath('/machines'))
  const setup = await orchestratorSettingsClient.getUsageSetup()
  if (setup.status === 'done') redirect(pagePath('/machines'))

  return (
    <AuthPage wide>
      <UsageSetupPageClient
        setup={setup}
        displayName={user.name || user.username}
      />
    </AuthPage>
  )
}

export const UsageSetupPageLoadingEntry = () => (
  <AuthPage wide>
    <UsageSetupPageClient loading />
  </AuthPage>
)

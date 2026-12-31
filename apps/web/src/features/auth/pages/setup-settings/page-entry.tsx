import { AuthPage } from '@/features/auth/components/auth-page'
import { readSetupSettingsFacts } from '@/server/setup/settings-facts'
import { SetupSettingsPageClient } from './page-client'

/** The layout lets only the initial administrator here, and only while the setup is pending. */
export const SetupSettingsPageEntry = async () => (
  <AuthPage wide>
    <SetupSettingsPageClient facts={await readSetupSettingsFacts()} />
  </AuthPage>
)

export const SetupSettingsPageLoadingEntry = () => (
  <AuthPage wide>
    <SetupSettingsPageClient loading />
  </AuthPage>
)

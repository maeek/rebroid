import { redirect } from 'next/navigation'
import { AuthPage } from '@/features/auth/components/auth-page'
import { MfaSetupPanel } from '@/features/auth/components/mfa-setup-panel'
import { mfaSetupRequired } from '@/server/auth/account-policy'
import { getMfaSetupUser } from '@/server/auth/authorization'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/setup/mfa')

// Confirmation revokes the session. This completion screen must outlive the protected shell.
export default async function MfaSetupPage() {
  const user = await getMfaSetupUser()
  if (user.mfaEnabled) redirect(pagePath('/account/security'))
  return (
    <AuthPage>
      <MfaSetupPanel required={mfaSetupRequired(user)} />
    </AuthPage>
  )
}

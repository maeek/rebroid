import { redirect } from 'next/navigation'
import { AuthPage } from '@/features/auth/components/auth-page'
import { MfaSetupPanel } from '@/features/auth/components/mfa-setup-panel'
import { mfaSetupRequired } from '@/server/auth/account-policy'
import { getMfaSetupUser } from '@/server/auth/authorization'

// Confirmation revokes the session. This completion screen must outlive the protected shell.
export default async function MfaSetupPage() {
  const user = await getMfaSetupUser()
  if (user.mfaEnabled) redirect('/preferences/security')
  return (
    <AuthPage>
      <MfaSetupPanel required={mfaSetupRequired(user)} />
    </AuthPage>
  )
}

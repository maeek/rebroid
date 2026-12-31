import { redirect } from 'next/navigation'
import { AuthPage } from '@/features/auth/components/auth-page'
import { firstPaintBudgetMs, settleWithin } from '@/lib/async/settle-within'
import { getAuthenticatedUser } from '@/server/auth/authorization'
import { canSkipRequiredPasswordChange } from '@/server/auth/user-model'
import { findSetupAdministrator } from '@/server/backups/setup-administrator'
import { loadUsageSetupPending } from '@/server/orchestrator/features'
import { getWebSettings } from '@/server/web-settings/store'
import { safeReturnPath } from '@/shared/model/auth-return-path'
import { firstSearchParamValue } from '@/shared/model/search-params'
import { RequiredPasswordChangePageClient } from './page-client'

/** Whether more steps follow. The form does not wait long for the answer, because it works without it. */
const startsSetup = async (isPlatformAdmin: boolean) => {
  if (!isPlatformAdmin || !(await findSetupAdministrator())) return false
  return (await settleWithin(loadUsageSetupPending(), firstPaintBudgetMs))?.value ?? false
}

export const RequiredPasswordChangePageEntry = async ({
  searchParams
}: {
  searchParams: Promise<{ returnTo?: string | string[] }>
}) => {
  const returnTo = safeReturnPath(firstSearchParamValue((await searchParams).returnTo))
  const [user, settings] = await Promise.all([getAuthenticatedUser(), getWebSettings()])

  if (!user.passwordChangeRequired) {
    redirect(returnTo ?? '/')
  }

  return (
    <AuthPage>
      <RequiredPasswordChangePageClient
        displayName={user.name || user.username}
        username={user.username}
        canSkip={canSkipRequiredPasswordChange(user)}
        returnTo={returnTo}
        passwordMinimumLength={settings.passwordMinimumLength}
        firstStep={await startsSetup(user.isPlatformAdmin)}
      />
    </AuthPage>
  )
}

export const RequiredPasswordChangePageLoadingEntry = () => (
  <AuthPage>
    <RequiredPasswordChangePageClient loading />
  </AuthPage>
)

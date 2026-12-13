import { type ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { AuthPage } from '@/features/auth/components/auth-page'
import { getAuthenticatedUser } from '@/server/auth/authorization'
import { canSkipRequiredPasswordChange } from '@/server/auth/user-model'
import { setupRestoreOffered } from '@/server/backups/restore-service'
import { getWebSettings } from '@/server/web-settings/store'
import { safeReturnPath } from '@/shared/model/auth-return-path'
import { firstSearchParamValue } from '@/shared/model/search-params'
import { RequiredPasswordChangePageClient } from './page-client'

export const RequiredPasswordChangePageEntry = async ({
  searchParams,
  restore
}: {
  searchParams: Promise<{ returnTo?: string | string[] }>
  /** Restore from backup, shown only to the initial administrator of an empty instance. */
  restore?: ReactNode
}) => {
  const returnTo = safeReturnPath(firstSearchParamValue((await searchParams).returnTo))
  const [user, settings] = await Promise.all([getAuthenticatedUser(), getWebSettings()])

  if (!user.passwordChangeRequired) {
    redirect(returnTo ?? '/')
  }
  const restoreOffered = Boolean(restore) && user.isPlatformAdmin && (await setupRestoreOffered())

  return (
    <AuthPage>
      <RequiredPasswordChangePageClient
        displayName={user.name || user.username}
        username={user.username}
        canSkip={canSkipRequiredPasswordChange(user)}
        returnTo={returnTo}
        passwordMinimumLength={settings.passwordMinimumLength}
        restore={restoreOffered ? restore : undefined}
      />
    </AuthPage>
  )
}

export const RequiredPasswordChangePageLoadingEntry = () => (
  <AuthPage>
    <RequiredPasswordChangePageClient loading />
  </AuthPage>
)

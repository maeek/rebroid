'use client'

import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { AccountApiTokens } from '../../ui/account-api-tokens'
import { AccountMfaSettings } from '../../ui/account-mfa-settings'
import { AccountPasswordSettings } from '../../ui/account-password-settings'
import { AccountSessionsSection } from '../../ui/account-sessions-section'
import { SavedSignInsSection } from '../../ui/saved-sign-ins-section'
import type { AccountSession } from '@/shared/contracts/account-session'
import type { ApiTokenSummary, ApiTokenScope } from '@/shared/contracts/api-token'

export const PreferencesSecurityPageClient = ({
  mfaEnabled,
  mfaRequired = false,
  tokenMaxExpiryDays,
  sessions,
  apiTokens = [],
  tokenScopes = [],
  savedSignIns = false,
  loading = false
}: {
  mfaEnabled: boolean
  mfaRequired?: boolean
  tokenMaxExpiryDays?: number
  apiTokens?: ApiTokenSummary[]
  tokenScopes?: ApiTokenScope[]
  /** Whether the account can save sign-ins for remote desktops. */
  savedSignIns?: boolean
  sessions?: AccountSession[]
  loading?: boolean
}) => {
  const t = useTranslations('settingsSecurity.page')
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page='/account/security'
        description={t('description')}
      />
      <PageContent>
        <SettingsSections>
          <AccountPasswordSettings loading={loading} />
          <AccountMfaSettings
            initialEnabled={mfaEnabled}
            required={mfaRequired}
            loading={loading}
          />
          <AccountApiTokens
            tokens={apiTokens}
            scopes={tokenScopes}
            maxExpiryDays={tokenMaxExpiryDays}
          />
          {savedSignIns ? <SavedSignInsSection /> : null}
        </SettingsSections>
        <AccountSessionsSection
          sessions={sessions}
          loading={loading}
        />
      </PageContent>
    </StandardPage>
  )
}

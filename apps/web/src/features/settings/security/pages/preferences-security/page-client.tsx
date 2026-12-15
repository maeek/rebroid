'use client'

import { useTranslations } from 'next-intl'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { AccountApiTokens } from '../../ui/account-api-tokens'
import { AccountMfaSettings } from '../../ui/account-mfa-settings'
import { AccountPasswordSettings } from '../../ui/account-password-settings'
import { AccountSessionsSection } from '../../ui/account-sessions-section'
import type { AccountSession } from '@/shared/contracts/account-session'
import type { ApiTokenSummary, ApiTokenScope } from '@/shared/contracts/api-token'

export const PreferencesSecurityPageClient = ({
  mfaEnabled,
  mfaRequired = false,
  tokenMaxExpiryDays,
  sessions,
  apiTokens = [],
  tokenScopes = [],
  loading = false
}: {
  mfaEnabled: boolean
  mfaRequired?: boolean
  tokenMaxExpiryDays?: number
  apiTokens?: ApiTokenSummary[]
  tokenScopes?: ApiTokenScope[]
  sessions?: AccountSession[]
  loading?: boolean
}) => {
  const t = useTranslations('settingsSecurity.page')
  return (
    <EditorPage className='gap-2'>
      <PageHeader
        section={{ label: t('section') }}
        title={t('title')}
        description={t('description')}
      />
      <PageContent>
        <div className='grid min-w-0 gap-x-form-column gap-y-6 lg:grid-cols-2'>
          <AccountPasswordSettings loading={loading} />
          <AccountMfaSettings
            initialEnabled={mfaEnabled}
            required={mfaRequired}
            loading={loading}
          />
        </div>
        <AccountApiTokens
          tokens={apiTokens}
          scopes={tokenScopes}
          maxExpiryDays={tokenMaxExpiryDays}
        />
        <AccountSessionsSection
          sessions={sessions}
          loading={loading}
        />
      </PageContent>
    </EditorPage>
  )
}

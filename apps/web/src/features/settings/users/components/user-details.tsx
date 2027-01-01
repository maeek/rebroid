'use client'

import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsFailed,
  DataGridDetailsItem,
  DataGridDetailsList,
  DataGridDetailsLoading,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { useDetailsRead } from '@/shared/ui/data-grid/use-details-read'
import { AccessDetails } from './access-details'
import type { UserGlance } from '@/shared/contracts/account-glance'
import type { UserListEntry } from '@/shared/contracts/auth-user'

/** Whether an account is in use and how it signs in, what its groups come to, and where it is signed in. */
export const UserDetails = ({ user }: { user: UserListEntry }) => {
  const t = useTranslations('settingsUsers.userList')
  const tSessions = useTranslations('settingsSecurity.sessions')
  const formatters = useFormatters()
  const { data: glance, failed } = useDetailsRead<UserGlance>(
    `/api/bff/users/${encodeURIComponent(user.id)}`,
    `${user.groupIds.join()}|${user.disabled}`
  )
  return (
    <>
      <DataGridDetailsSection title={t('rowDetails.account')}>
        <DataGridDetailsFacts>
          <DataGridDetailsFact label={t('filters.mfa')}>
            {user.mfaEnabled ? t('filters.mfaEnabled') : t('filters.mfaDisabled')}
          </DataGridDetailsFact>
          {glance ? (
            <>
              <DataGridDetailsFact label={t('rowDetails.lastActive')}>
                {glance.lastActiveAt ? formatters.dateTime(glance.lastActiveAt) : t('rowDetails.neverActive')}
              </DataGridDetailsFact>
              <DataGridDetailsFact label={t('rowDetails.created')}>
                {formatters.dateTime(glance.createdAt)}
              </DataGridDetailsFact>
            </>
          ) : null}
        </DataGridDetailsFacts>
        {glance || failed ? null : <DataGridDetailsLoading rows={2} />}
        {failed ? <DataGridDetailsFailed /> : null}
      </DataGridDetailsSection>
      {glance ? (
        <>
          <AccessDetails
            administrator={glance.isPlatformAdmin}
            permissions={glance.effectivePermissions}
            quotas={glance.quotas}
          />
          <DataGridDetailsSection title={tSessions('title')}>
            {glance.sessions.length > 0 ? (
              <DataGridDetailsList items={glance.sessions}>
                {session => (
                  <DataGridDetailsItem
                    key={session.id}
                    aside={<DataGridTime value={session.lastActiveAt} />}
                  >
                    {tSessions('label', { browser: session.browser, os: session.operatingSystem })}
                  </DataGridDetailsItem>
                )}
              </DataGridDetailsList>
            ) : (
              <p className='text-sm text-foreground-muted'>{tSessions('empty.title')}</p>
            )}
          </DataGridDetailsSection>
        </>
      ) : null}
    </>
  )
}

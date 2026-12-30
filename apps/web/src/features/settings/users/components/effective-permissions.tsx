'use client'

import { useTranslations } from 'next-intl'
import { StateView } from '@/shared/ui/state-view'
import { PermissionAreas } from './permission-areas'
import type { EffectiveAccess } from '@/shared/permissions/effective-access'

/** Administrators have every permission whatever their groups say, so there is nothing to list. */
export const AdministratorPermissions = () => {
  const t = useTranslations('settingsUsers.permissionEditor.administrator')
  return (
    <StateView
      kind='not-applicable'
      title={t('title')}
      description={t('description')}
    />
  )
}

/** What a user may do and which groups decide it, also for groups that are not saved yet. It changes nothing. */
export const EffectivePermissions = ({
  access,
  disabled,
  loading = false
}: {
  access?: EffectiveAccess
  disabled?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('settingsUsers.permissionEditor.noGroup')
  if (!loading && access?.isPlatformAdmin) return <AdministratorPermissions />
  if (!loading && access?.groups.length === 0) {
    return (
      <StateView
        kind='empty'
        artwork='accounts'
        title={t('title')}
        description={t('description')}
      />
    )
  }
  return (
    <PermissionAreas
      decisions={access?.decisions ?? {}}
      disabled={disabled}
      loading={loading}
    />
  )
}

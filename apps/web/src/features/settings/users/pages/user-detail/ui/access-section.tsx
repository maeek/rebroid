'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Section } from '@/components/ui/section'
import { placeInZonesAction } from '@/server/orchestrator/zones/actions'
import { updateUserAction } from '@/server/users/actions/update-user-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { administratorsGroupId, resolveEffectiveAccess } from '@/shared/permissions/effective-access'
import { GroupMembershipPicker } from '@/shared/ui/group-membership-picker'
import { SettingsBlock, SettingsField, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { ZonePlacementSection } from '@/shared/ui/zones/zone-placement-section'
import { EffectivePermissions } from '../../../components/effective-permissions'
import { LimitResults } from '../../../components/limit-results'
import { useRefusedFields } from '../../../components/use-refused-fields'
import { GroupOrder } from './group-order'
import type { PublicUser, UserGroup } from '@/shared/contracts/auth-user'
import type { EffectiveAccess } from '@/shared/permissions/effective-access'

type AccessDraft = { groupIds: string[] }

const toAccessDraft = ({ groupIds }: AccessDraft): AccessDraft => ({ groupIds })

/** Which group the limits come from, in words. */
const useLimitSource = () => {
  const t = useTranslations('settingsUsers.user.limits')
  return ({ groups, isPlatformAdmin }: EffectiveAccess) => {
    const last = groups.at(-1)
    if (isPlatformAdmin) return t('administrator')
    return last ? t('from', { group: last.name }) : t('withoutGroup')
  }
}

/** The groups of a user, and what they come to while they are chosen. */
export const UserAccessSection = ({
  user,
  groups,
  own
}: {
  user?: PublicUser
  groups: UserGroup[]
  /** The account of the administrator who looks at it. */
  own: boolean
}) => {
  const t = useTranslations('settingsUsers.user')
  const router = useRouter()
  const limitSource = useLimitSource()
  const fields = useRefusedFields()
  const [leavingAdministrators, setLeavingAdministrators] = useState(false)
  const form = useSavedDraft<AccessDraft, AccessDraft>({
    saved: { groupIds: user?.groupIds ?? [] },
    toDraft: toAccessDraft,
    save: async (draft, saved) => {
      if (!user) return saved
      const updated = unwrapActionResult(await updateUserAction(user.id, draft))
      router.refresh()
      return toAccessDraft(updated)
    },
    failed: error => fields.refuse(t('saveFailed'), error),
    loading: !user
  })
  const { groupIds } = form.draft
  const access = useMemo(() => resolveEffectiveAccess(groups, groupIds), [groupIds, groups])
  const change = (next: string[]) => {
    fields.clear()
    form.change({ groupIds: next })
  }
  const losesAdministrators =
    own && form.saved.groupIds.includes(administratorsGroupId) && !groupIds.includes(administratorsGroupId)

  const settings = (
    <SettingsSections>
      <SettingsSection
        title={t('groups.title')}
        description={t('groups.description')}
      >
        <SettingsField
          wide
          field='groupIds'
          label={t('groups.label')}
          description={groupIds.length === 0 ? t('groups.none') : undefined}
          error={fields.errors.groupIds}
        >
          <GroupMembershipPicker
            groups={groups}
            selectedGroupIds={groupIds}
            disabled={form.disabled}
            onChange={change}
          />
        </SettingsField>
        {groupIds.length > 1 ? (
          <SettingsBlock className='grid gap-3'>
            <div className='grid gap-1'>
              <p className='text-sm leading-5 font-medium touch:text-base/6'>{t('groups.order')}</p>
              <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>{t('groups.orderHint')}</p>
            </div>
            <GroupOrder
              groups={groups}
              groupIds={groupIds}
              disabled={form.disabled}
              onChange={change}
            />
          </SettingsBlock>
        ) : null}
      </SettingsSection>
      {user && !user.isPlatformAdmin ? (
        <ZonePlacementSection
          kind='users'
          memberId={user.id}
          name={user.name || user.username}
          place={placeInZonesAction}
        />
      ) : null}
      <SettingsSection
        title={t('limits.title')}
        description={user ? limitSource(access) : undefined}
      >
        <SettingsBlock>
          <LimitResults
            quotas={access.quotas}
            loading={!user}
          />
        </SettingsBlock>
      </SettingsSection>
    </SettingsSections>
  )

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <div ref={fields.root}>{user ? settings : <FormLoadingBoundary>{settings}</FormLoadingBoundary>}</div>
      <Section
        surface='plain'
        title={t('permissions.title')}
        description={t('permissions.description')}
      >
        <EffectivePermissions
          access={access}
          disabled={form.pending}
          loading={!user}
        />
      </Section>
      <UnsavedChanges
        {...form.bar}
        note={t('groups.screens')}
        onSave={() => {
          if (losesAdministrators) setLeavingAdministrators(true)
          else void form.save()
        }}
        onDiscard={() => {
          fields.clear()
          form.discard()
        }}
      />
      <ConfirmMutationDialog
        open={leavingAdministrators}
        tone='warning'
        title={t('groups.leave.title')}
        description={t('groups.leave.description')}
        confirmLabel={t('groups.leave.action')}
        pending={form.pending}
        pendingLabel={t('groups.leave.pending')}
        onConfirm={() => void form.save().then(() => setLeavingAdministrators(false))}
        onOpenChange={setLeavingAdministrators}
      />
    </FieldChangesProvider>
  )
}

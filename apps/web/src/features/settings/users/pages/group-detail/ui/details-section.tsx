'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { placeInZonesAction } from '@/server/orchestrator/zones/actions'
import { updateUserGroupAction } from '@/server/users/actions/update-user-group-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useResourceLimitBounds } from '@/shared/model/settings/use-resource-limit-bounds'
import { administratorsGroupId, isBuiltInGroup } from '@/shared/permissions/effective-access'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { ZonePlacementSection } from '@/shared/ui/zones/zone-placement-section'
import { GroupDetailFields } from '../../../components/group-detail-fields'
import { LimitFields, useLimitErrors } from '../../../components/limit-fields'
import { useRefusedFields } from '../../../components/use-refused-fields'
import { changedValues } from '../../../model/changed-values'
import { limitKeys, limitProblems, toLimitDraft, toQuotas, type LimitDraft } from '../../../model/limits'
import type { GroupActions } from '../../../components/use-group-actions'
import type { UserGroup } from '@/shared/contracts/auth-user'

type SavedDetails = Pick<UserGroup, 'name' | 'description' | 'quotas'>
type DetailsDraft = { name: string; description: string } & LimitDraft

const toDetails = ({ name, description, quotas }: SavedDetails): SavedDetails => ({ name, description, quotas })
const toDetailsDraft = ({ name, description, quotas }: SavedDetails): DetailsDraft => ({
  name,
  description,
  ...toLimitDraft(quotas)
})

const emptyDetails: SavedDetails = { name: '', description: '', quotas: defaultUserQuota }

/** The fields that differ, as the request takes them. The limits only go together. */
const changesOf = (draft: DetailsDraft, saved: SavedDetails) => {
  const { name, description, ...changedLimits } = changedValues(draft, toDetailsDraft(saved))
  return {
    ...(name !== undefined && { name }),
    ...(description !== undefined && { description }),
    ...(limitKeys.some(key => key in changedLimits) && { quotas: toQuotas(draft, saved.quotas) })
  }
}

const formId = 'group-details-form'

export const GroupDetailsSection = ({ group, actions }: { group?: UserGroup; actions: GroupActions }) => {
  const t = useTranslations('settingsUsers.group')
  const router = useRouter()
  const fields = useRefusedFields()
  const limitErrors = useLimitErrors()
  const administrators = group?.id === administratorsGroupId
  const bounds = useResourceLimitBounds(group !== undefined && !administrators)
  const form = useSavedDraft<SavedDetails, DetailsDraft>({
    saved: toDetails(group ?? emptyDetails),
    toDraft: toDetailsDraft,
    save: async (draft, saved) => {
      if (!group) return saved
      const updated = unwrapActionResult(await updateUserGroupAction(group.id, changesOf(draft, saved)))
      router.refresh()
      return toDetails(updated)
    },
    failed: error => fields.refuse(t('saveFailed'), error),
    loading: !group
  })
  const { draft } = form
  const change = (patch: Partial<DetailsDraft>) => {
    fields.edited(patch)
    form.change(patch)
  }
  const save = () => {
    if (form.bar.changeCount === 0) return
    const problems = {
      ...(draft.name.trim() === '' && { name: t('details.nameMissing') }),
      ...limitErrors(limitProblems(draft, form.saved.quotas, bounds), bounds)
    }
    if (Object.keys(problems).length > 0) fields.mark(problems)
    else void form.save()
  }

  const sections = (
    <SettingsSections>
      <form
        id={formId}
        noValidate
        onSubmit={event => {
          event.preventDefault()
          save()
        }}
      >
        <fieldset
          disabled={form.pending}
          className='grid min-w-0 gap-5'
        >
          <GroupDetailFields
            draft={draft}
            errors={fields.errors}
            onChange={change}
          />
          {administrators ? (
            <SettingsSection title={t('unlimited.section')}>
              <SettingsItem
                title={t('unlimited.title')}
                description={t('unlimited.description')}
              />
            </SettingsSection>
          ) : (
            <LimitFields
              draft={draft}
              saved={form.saved.quotas}
              bounds={bounds}
              errors={fields.errors}
              disabled={form.pending}
              onChange={change}
            />
          )}
        </fieldset>
      </form>
      {group && !administrators ? (
        <ZonePlacementSection
          kind='groups'
          memberId={group.id}
          name={group.name}
          place={placeInZonesAction}
        />
      ) : null}
      {group && !isBuiltInGroup(group.id) ? (
        <SettingsSection
          title={t('delete.section')}
          tone='danger'
        >
          <SettingsItem
            title={t('delete.title')}
            description={t('delete.description')}
          >
            <Button
              type='button'
              variant='danger'
              size='sm'
              disabled={actions.pending}
              onClick={() => actions.askDelete([group])}
            >
              {t('delete.action')}
            </Button>
          </SettingsItem>
        </SettingsSection>
      ) : null}
    </SettingsSections>
  )
  if (!group) return <FormLoadingBoundary>{sections}</FormLoadingBoundary>
  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <div ref={fields.root}>{sections}</div>
      <UnsavedChanges
        {...form.bar}
        form={formId}
        onDiscard={() => {
          fields.clear()
          form.discard()
        }}
      />
    </FieldChangesProvider>
  )
}

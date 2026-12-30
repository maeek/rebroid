'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Section } from '@/components/ui/section'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { createUserGroupAction } from '@/server/users/actions/create-user-group-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useResourceLimitBounds } from '@/shared/model/settings/use-resource-limit-bounds'
import { pagePath } from '@/shared/navigation/path'
import { newGroupPermissions } from '@/shared/permissions/access-levels'
import { allPermissionIds, defaultUserQuota, hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { CreateSummary, createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { CopyPermissionsButton } from '../../components/copy-permissions-button'
import { GroupDetailFields } from '../../components/group-detail-fields'
import { LimitFields, useLimitErrors } from '../../components/limit-fields'
import { useLimitText } from '../../components/limit-results'
import { PermissionAreas } from '../../components/permission-areas'
import { useRefusedFields } from '../../components/use-refused-fields'
import { limitKeys, limitProblems, toLimitDraft, toQuotas, type LimitDraft } from '../../model/limits'

type GroupDraft = { name: string; description: string; permissions: PermissionMap } & LimitDraft

const newGroup = (): GroupDraft => ({
  name: '',
  description: '',
  permissions: { ...newGroupPermissions },
  ...toLimitDraft(defaultUserQuota)
})

/** The new group in a few lines, as the form currently describes it. */
const GroupSummary = ({ draft }: { draft: GroupDraft }) => {
  const t = useTranslations('settingsUsers')
  const limitText = useLimitText()
  const quotas = toQuotas(draft, defaultUserQuota)
  const granted = allPermissionIds.filter(id => hasPermission(draft.permissions, id)).length
  const rows: [label: string, value: string][] = [
    ...limitKeys.map((key): [string, string] => [
      t(`limits.${key}.label`),
      draft[key]?.trim() === '' ? '–' : limitText(key, quotas[key])
    ]),
    [t('group.permissions.title'), t('permissionEditor.granted', { granted, count: allPermissionIds.length })]
  ]
  return (
    <div className='grid gap-4'>
      <div className='flex min-w-0 items-center gap-3'>
        <ResourceTile type='group' />
        <strong className='min-w-0 truncate text-base font-medium'>{draft.name.trim() || t('newGroup.unnamed')}</strong>
      </div>
      <dl className='grid gap-2 text-sm touch:text-base/6'>
        {rows.map(([label, value]) => (
          <div
            key={label}
            className='grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3'
          >
            <dt className='text-foreground-muted'>{label}</dt>
            <dd className='min-w-0 [overflow-wrap:anywhere]'>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** A group is made with the sections it has once it is saved. */
export const NewGroupPageClient = ({ loading = false }: { loading?: boolean }) => {
  const t = useTranslations('settingsUsers')
  const router = useRouter()
  const fields = useRefusedFields()
  const limitErrors = useLimitErrors()
  const bounds = useResourceLimitBounds(!loading)
  const [draft, setDraft] = useState(newGroup)
  const { run, pending } = useAction()
  const change = (patch: Partial<GroupDraft>) => {
    fields.edited(patch)
    setDraft(current => ({ ...current, ...patch }))
  }

  const create = () => {
    if (pending) return
    const problems = {
      ...(draft.name.trim() === '' && { name: t('group.details.nameMissing') }),
      ...limitErrors(limitProblems(draft, defaultUserQuota, bounds), bounds)
    }
    if (Object.keys(problems).length > 0) {
      fields.mark(problems)
      return
    }
    const { name, description, permissions } = draft
    void run(
      async () => {
        const group = unwrapActionResult(
          await createUserGroupAction({ name, description, permissions, quotas: toQuotas(draft, defaultUserQuota) })
        )
        toast({ title: t('newGroup.created', { name: group.name }), variant: 'success' })
        router.push(pagePath('/admin/security/groups'))
      },
      { failed: error => fields.refuse(t('newGroup.createFailed'), error) }
    )
  }

  const marked = Object.keys(fields.errors).length > 0
  const disabled = loading || pending
  const settings = (
    <SettingsSections>
      <GroupDetailFields
        draft={draft}
        errors={fields.errors}
        onChange={change}
      />
      <LimitFields
        draft={draft}
        saved={defaultUserQuota}
        bounds={bounds}
        errors={fields.errors}
        disabled={disabled}
        onChange={change}
      />
    </SettingsSections>
  )
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page='/admin/security/groups/new'
        description={t('newGroup.description')}
      />
      <PageContent>
        <div
          ref={fields.root}
          className={createPageClassName}
        >
          <div className={createPageGridClassName}>
            <fieldset
              disabled={disabled}
              className='grid min-w-0 gap-6'
            >
              {loading ? <FormLoadingBoundary>{settings}</FormLoadingBoundary> : settings}
              <Section
                surface='plain'
                title={t('group.permissions.title')}
                description={t('group.permissions.description')}
              >
                <PermissionAreas
                  permissions={draft.permissions}
                  disabled={disabled}
                  loading={loading}
                  onChange={permissions => change({ permissions })}
                  actions={
                    <CopyPermissionsButton
                      disabled={disabled}
                      onCopy={permissions => change({ permissions })}
                    />
                  }
                />
              </Section>
            </fieldset>
            <CreateSummary
              label={t('newGroup.summary')}
              detailsTitle={t('newGroup.summary')}
              details={() => <GroupSummary draft={draft} />}
              status={marked ? t('newGroup.correct') : draft.name.trim() || t('newGroup.unnamed')}
              tone={marked ? 'warning' : 'success'}
              action={{
                label: t('newGroup.submit'),
                shortLabel: t('newGroup.submitShort'),
                pending,
                pendingLabel: t('newGroup.creating'),
                // Stays pressable, so that a press marks what is missing.
                disabled: loading,
                onClick: create
              }}
            />
          </div>
        </div>
      </PageContent>
    </StandardPage>
  )
}

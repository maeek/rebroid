'use client'

import { useTranslations } from 'next-intl'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Skeleton } from '@/components/ui/skeleton'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { AccountSessionsSection } from '../security/ui/account-sessions-section'
import { AccessEditorLayout } from './components/access-editor-layout'
import { EffectivePermissions } from './components/effective-permissions'
import { GroupMembershipDialog, GroupMembershipEditor } from './components/group-membership-editor'
import { GroupDetailsSections, UserAccountSections } from './components/identity-fields'
import { PermissionAreas } from './components/permission-areas'
import { EffectiveQuotaFields, QuotaFields } from './components/quota-fields'
import { GroupsSettings } from './groups-settings'
import { UsersSettings } from './users-settings'
import type { AppPath } from '@/shared/navigation/pages'

const UsersHeaderSkeleton = ({
  page,
  description,
  withAvatar = false
}: {
  page: AppPath
  description: string
  withAvatar?: boolean
}) => (
  <CompactPageHeader
    inlineActions
    page={page}
    title={<Skeleton className='h-9 w-48 max-w-[50vw] max-sm:h-7' />}
    description={description}
    leading={withAvatar ? <Skeleton className='size-12 rounded-full max-sm:size-10' /> : undefined}
  />
)

export const UsersPageSkeleton = () => (
  <UsersSettings
    initialUsers={[]}
    initialGroups={[]}
    newUserPolicy={{
      passwordMinimumLength: 12,
      defaultGroupIds: ['users'],
      passwordChangeRequired: true,
      defaultLocale: 'en'
    }}
    loading
  />
)

export const GroupsPageSkeleton = () => (
  <GroupsSettings
    initialGroups={[]}
    memberCounts={{}}
    loading
  />
)

export const UserEditPageSkeleton = () => {
  const t = useTranslations('settingsUsers')
  return (
    <EditorPage className='gap-2'>
      <UsersHeaderSkeleton
        page='/admin/security/users/[id]'
        description={t('userEditor.description')}
        withAvatar
      />
      <EditBodySkeleton variant='user' />
    </EditorPage>
  )
}

export const GroupEditPageSkeleton = () => {
  const t = useTranslations('settingsUsers')
  return (
    <EditorPage className='gap-2'>
      <UsersHeaderSkeleton
        page='/admin/security/groups/[id]'
        description={t('groupEditor.description')}
      />
      <EditBodySkeleton variant='group' />
    </EditorPage>
  )
}

const EditBodySkeleton = ({ variant }: { variant: 'user' | 'group' }) => {
  const t = useTranslations('settingsUsers')
  return (
    <PageContent>
      <AccessEditorLayout
        identity={
          <FormLoadingBoundary>
            {variant === 'user' ? <UserAccountSections disabled /> : <GroupDetailsSections disabled />}
          </FormLoadingBoundary>
        }
        loading
        access={
          variant === 'user' ? (
            <GroupMembershipEditor
              groups={[]}
              selectedGroupIds={[]}
              onChange={() => undefined}
              loading
            />
          ) : undefined
        }
        permissionsAction={
          variant === 'user' ? (
            <GroupMembershipDialog
              groups={[]}
              selectedGroupIds={[]}
              onChange={() => undefined}
              disabled
              label={t('membership.dialogTitle')}
            />
          ) : undefined
        }
        permissions={
          variant === 'user' ? (
            <EffectivePermissions loading />
          ) : (
            <PermissionAreas
              permissions={{}}
              onChange={() => undefined}
              loading
            />
          )
        }
        quotasDescription={variant === 'user' ? t('userEditor.quotasDescription') : undefined}
        quotas={
          variant === 'user' ? (
            <EffectiveQuotaFields loading />
          ) : (
            <FormLoadingBoundary>
              <QuotaFields
                quotas={{}}
                onChange={() => undefined}
              />
            </FormLoadingBoundary>
          )
        }
      />
      {variant === 'user' ? (
        <AccountSessionsSection
          userId={null}
          loading
        />
      ) : null}
    </PageContent>
  )
}

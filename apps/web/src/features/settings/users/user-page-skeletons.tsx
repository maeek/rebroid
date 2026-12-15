'use client'

import { IconDeviceFloppy } from '@tabler/icons-react'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { AccountSessionsSection } from '../security/ui/account-sessions-section'
import { AccessEditorLayout } from './components/access-editor-layout'
import { GroupMembershipDialog, GroupMembershipEditor } from './components/group-membership-editor'
import { GroupDetailsSections, UserAccountSections } from './components/identity-fields'
import { PermissionEditor } from './components/permission-editor'
import { EffectiveQuotaFields, QuotaFields } from './components/quota-fields'
import { GroupsSettings } from './groups-settings'
import { UsersSettings } from './users-settings'

const UsersHeaderSkeleton = ({
  title,
  description,
  trail = [],
  withAvatar = false
}: {
  title: string
  description: string
  trail?: Array<{ label: string; href?: string }>
  withAvatar?: boolean
}) => {
  return (
    <CompactPageHeader
      inlineActions
      section={{ label: 'Users & groups' }}
      trail={trail}
      title={<Skeleton className='h-9 w-48 max-w-[50vw] max-sm:h-7' />}
      breadcrumbLabel={title}
      actions={
        <MutationButton
          pendingLabel='Saving…'
          success={false}
          disabled
        >
          <IconDeviceFloppy className='size-4' />
          Save {withAvatar ? 'User' : 'Group'}
        </MutationButton>
      }
      description={description}
      leading={withAvatar ? <Skeleton className='size-12 rounded-full max-sm:size-10' /> : undefined}
    />
  )
}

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
    loading
  />
)

export const UserEditPageSkeleton = () => (
  <EditorPage className='gap-2'>
    <UsersHeaderSkeleton
      trail={[{ label: 'Users', href: '/security/users' }]}
      title='User'
      description='Account settings, quotas, groups, and permissions.'
      withAvatar
    />
    <EditBodySkeleton variant='user' />
  </EditorPage>
)

export const GroupEditPageSkeleton = () => (
  <EditorPage className='gap-2'>
    <UsersHeaderSkeleton
      trail={[{ label: 'Groups', href: '/security/groups' }]}
      title='Group'
      description='Default permissions and quotas for group members.'
    />
    <EditBodySkeleton variant='group' />
  </EditorPage>
)

const EditBodySkeleton = ({ variant }: { variant: 'user' | 'group' }) => (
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
            label='Edit group membership'
          />
        ) : undefined
      }
      permissions={
        <PermissionEditor
          permissions={{}}
          loading
          onChange={variant === 'group' ? () => undefined : undefined}
        />
      }
      quotasDescription={variant === 'user' ? 'Effective limits from the selected groups.' : undefined}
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

import type { ReactNode } from 'react'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { GroupPageClient } from './pages/group-detail/page-client'
import { NewGroupPageClient } from './pages/group-new/page-client'
import { UserPageClient } from './pages/user-detail/page-client'
import type { PublicUser, UserGroup } from '@/shared/contracts/auth-user'

const group: UserGroup = {
  id: 'preview-group',
  name: 'Operators',
  description: 'Platform operators',
  permissions: { 'applications:create': true, 'applications:start': true, 'applications:view-logs': true },
  quotas: defaultUserQuota,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01'
}
const auditorGroup: UserGroup = {
  ...group,
  id: 'preview-auditors',
  name: 'Auditors',
  description: 'Read application logs and diagnostics',
  permissions: { 'applications:view-logs': true, 'applications:create': false }
}
const previewGroups: UserGroup[] = [
  group,
  auditorGroup,
  ...Array.from({ length: 12 }, (_, index) => ({
    ...group,
    id: `team-${index}`,
    name: `Operations team ${index + 1}`,
    description: `Manage regional applications and devices for team ${index + 1}.`
  }))
]

const user: PublicUser = {
  id: 'preview-user',
  username: 'operator',
  name: 'Platform operator',
  isPlatformAdmin: false,
  groupIds: previewGroups.slice(0, 12).map(item => item.id),
  disabled: false,
  passwordChangeRequired: false,
  mfaEnabled: false,
  sessionVersion: 1,
  avatarDataUrl: null,
  accentColor: 'blue',
  locale: 'en',
  localeSource: 'default',
  effectivePermissions: {},
  effectiveQuotas: defaultUserQuota,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01'
}

const userData = {
  user,
  groups: previewGroups,
  passwordMinimumLength: 12,
  currentUserId: 'preview-admin',
  sessions: []
}

const editors = {
  user: (
    <UserPageClient
      id={user.id}
      view='overview'
      data={userData}
    />
  ),
  'user-access': (
    <UserPageClient
      id={user.id}
      view='access'
      data={userData}
    />
  ),
  'user-loading': (
    <UserPageClient
      id={user.id}
      view='overview'
    />
  ),
  group: (
    <GroupPageClient
      id={group.id}
      view='overview'
      data={{ group, memberCount: 3 }}
    />
  ),
  'group-permissions': (
    <GroupPageClient
      id={group.id}
      view='permissions'
      data={{ group, memberCount: 3 }}
    />
  ),
  'group-loading': (
    <GroupPageClient
      id={group.id}
      view='overview'
    />
  ),
  'group-new': <NewGroupPageClient />
} satisfies Record<string, ReactNode>

export type UserEditorPreviewKind = keyof typeof editors

export const isUserEditorPreview = (kind: string | undefined): kind is UserEditorPreviewKind =>
  kind !== undefined && Object.hasOwn(editors, kind)

export const UserEditorPreview = ({ kind }: { kind: UserEditorPreviewKind }) => (
  <main className='min-h-screen bg-background pt-(--console-top-inset)'>
    <FeatureFlagsProvider>{editors[kind]}</FeatureFlagsProvider>
  </main>
)

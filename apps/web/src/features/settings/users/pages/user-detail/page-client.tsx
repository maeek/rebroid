'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { pagePath } from '@/shared/navigation/path'
import { AccountAvatar } from '@/shared/ui/account-avatar'
import { MachineActionsMenu } from '@/shared/ui/machine-actions/machine-action-menus'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { StateView } from '@/shared/ui/state-view'
import { AccountSessionsSection } from '../../../security/ui/account-sessions-section'
import { useUserActions } from '../../components/use-user-actions'
import { UserAccessSection } from './ui/access-section'
import { UserAccountSection } from './ui/account-section'
import type { AccountSession } from '@/shared/contracts/account-session'
import type { PublicUser, UserGroup } from '@/shared/contracts/auth-user'

export type UserView = 'overview' | 'access' | 'sessions'

const userPage = '/admin/security/users/[id]'
const viewPages = {
  overview: userPage,
  access: `${userPage}/access`,
  sessions: `${userPage}/sessions`
} as const satisfies Record<UserView, string>

const UserSections = ({ id, view, own }: { id: string; view: UserView; own: boolean }) => {
  const t = useTranslations('settingsUsers.user')
  // People end their own sessions on their own account page.
  const views: UserView[] = own && view !== 'sessions' ? ['overview', 'access'] : ['overview', 'access', 'sessions']
  return (
    <ResourceNavigation
      label={t('sections')}
      items={views.map(item => ({
        id: item,
        label: t(`views.${item}`),
        href: pagePath(viewPages[item], { id }),
        current: view === item
      }))}
    />
  )
}

const OwnSessions = () => {
  const t = useTranslations('settingsUsers.user.ownSessions')
  return (
    <StateView
      kind='not-applicable'
      title={t('title')}
      description={t('description')}
      actions={[{ label: t('action'), href: pagePath('/account/security') }]}
    />
  )
}

type UserPageData = {
  user: PublicUser
  groups: UserGroup[]
  passwordMinimumLength: number
  /** The administrator who looks at the page. */
  currentUserId: string
  /** Left out for the administrator's own account. */
  sessions?: AccountSession[]
}

export const UserPageClient = ({
  id,
  view,
  data
}: {
  id?: string
  view: UserView
  /** Missing before the server has answered. */
  data?: UserPageData
}) => {
  const t = useTranslations('settingsUsers.user')
  const router = useRouter()
  const actions = useUserActions({
    currentUserId: data?.currentUserId,
    passwordMinimumLength: data?.passwordMinimumLength ?? 0,
    onUpdated: router.refresh,
    onDeleted: () => router.replace(pagePath('/admin/security/users'))
  })
  const user = data?.user
  const own = user !== undefined && user.id === data?.currentUserId
  const name = user && (user.name || user.username)

  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page={viewPages[view]}
        resource={user?.username}
        title={name ?? <PageTitleSkeleton />}
        leading={
          user ? (
            <AccountAvatar
              name={name ?? ''}
              src={user.avatarDataUrl}
              className='size-12 max-sm:size-10'
            />
          ) : (
            <Skeleton className='size-12 rounded-full max-sm:size-10' />
          )
        }
        badges={
          user ? (
            <>
              {name === user.username ? null : <span>{user.username}</span>}
              {own ? <Badge variant='neutral'>{t('badges.own')}</Badge> : null}
              {user.disabled ? <Badge variant='neutral'>{t('badges.disabled')}</Badge> : null}
              {user.passwordChangeRequired ? <Badge variant='warning'>{t('badges.passwordChange')}</Badge> : null}
            </>
          ) : (
            <Skeleton className='h-4 w-20' />
          )
        }
        actions={
          user ? (
            <MachineActionsMenu
              name={name ?? user.username}
              groups={actions.groupsFor(user)}
            />
          ) : undefined
        }
      />
      <PageContent>
        {id ? (
          <UserSections
            id={id}
            view={view}
            own={own}
          />
        ) : null}
        {view === 'overview' ? (
          <UserAccountSection
            key={user ? 'read' : 'loading'}
            user={user}
            actions={actions}
          />
        ) : null}
        {view === 'access' ? (
          <UserAccessSection
            key={user ? 'read' : 'loading'}
            user={user}
            groups={data?.groups ?? []}
            own={own}
          />
        ) : null}
        {view === 'sessions' && own ? <OwnSessions /> : null}
        {view === 'sessions' && !own ? (
          <AccountSessionsSection
            userId={user?.id ?? null}
            sessions={data?.sessions}
            loading={!user}
          />
        ) : null}
      </PageContent>
      {actions.dialogs}
    </StandardPage>
  )
}

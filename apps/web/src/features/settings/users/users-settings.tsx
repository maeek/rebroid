'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useValueChange } from '@/hooks/use-value-change'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { CreateUserDialog } from './components/create-user-dialog'
import { useUserActions } from './components/use-user-actions'
import { UsersGrid } from './components/users-grid'
import type { UserListEntry, UserGroupOption } from '@/shared/contracts/auth-user'
import type { NewUserPolicy } from '@/shared/model/settings/account-policy'

export const UsersSettings = ({
  initialUsers,
  initialGroups: groups,
  newUserPolicy,
  currentUserId,
  loading = false
}: {
  loading?: boolean
  initialUsers: UserListEntry[]
  initialGroups: UserGroupOption[]
  newUserPolicy: NewUserPolicy
  /** The person who looks at the list. */
  currentUserId?: string
}) => {
  const t = useTranslations('settingsUsers')
  const [users, setUsers] = useState(initialUsers)
  useValueChange([initialUsers], () => setUsers(initialUsers))
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(users)
  const lastUserActionRef = useRef<HTMLElement | null>(null)
  const actions = useUserActions({
    currentUserId,
    passwordMinimumLength: newUserPolicy.passwordMinimumLength,
    finalFocus: lastUserActionRef,
    deselect,
    onUpdated: updated => setUsers(current => current.map(user => updated.get(user.id) ?? user)),
    onDeleted: ids => setUsers(current => current.filter(user => !ids.has(user.id)))
  })

  const upsertUser = (user: UserListEntry) => {
    setUsers(current => {
      if (current.some(item => item.id === user.id)) {
        return current.map(item => (item.id === user.id ? user : item))
      }

      return [user, ...current]
    })
  }

  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        page='/admin/security/users'
        actions={
          <CreateUserDialog
            disabled={loading}
            groups={groups}
            onCreated={upsertUser}
            policy={newUserPolicy}
          />
        }
      />
      <section
        aria-label={t('users.listLabel')}
        className='flex w-full flex-col gap-6 px-6 pb-16 max-sm:px-4'
        onFocusCapture={event => {
          if (event.currentTarget.contains(event.target)) lastUserActionRef.current = event.target
        }}
      >
        <UsersGrid
          loading={loading}
          users={users}
          groups={groups}
          actions={actions}
          selectedIds={selectedIds}
          setSelectedIds={setSelectedIds}
        />
      </section>
      {actions.dialogs}
    </StandardPage>
  )
}

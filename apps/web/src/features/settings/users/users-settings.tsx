'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { deleteUsersAction, setUsersDisabledAction } from '@/server/users/actions/bulk-account-actions'
import { deleteUserAction } from '@/server/users/actions/delete-user-action'
import { revokeAccountSessionsAction } from '@/server/users/actions/revoke-account-sessions-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { needsRefreshAfterBulk, runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { CreateUserDialog } from './components/create-user-dialog'
import { UsersGrid } from './components/users-grid'
import type { UserListEntry, UserGroupOption } from '@/shared/contracts/auth-user'
import type { NewUserPolicy } from '@/shared/model/settings/account-policy'

export const UsersSettings = ({
  initialUsers,
  initialGroups: groups,
  newUserPolicy,
  loading = false
}: {
  loading?: boolean
  initialUsers: UserListEntry[]
  initialGroups: UserGroupOption[]
  newUserPolicy: NewUserPolicy
}) => {
  const t = useTranslations('settingsUsers')
  const sessionsText = useTranslations('settingsSecurity.sessions')
  const failureText = useFailureText()
  const router = useRouter()
  const [users, setUsers] = useState(initialUsers)
  useValueChange([initialUsers], () => setUsers(initialUsers))
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(users)
  const { run, pendingKey: busyUserId = null } = useAction<string>()
  const [pendingDisableUsers, setPendingDisableUsers] = useState<UserListEntry[]>([])
  const lastUserActionRef = useRef<HTMLElement | null>(null)
  const [pendingSignOutUser, setPendingSignOutUser] = useState<UserListEntry | null>(null)
  const [pendingDeleteUser, setPendingDeleteUser] = useState<UserListEntry | null>(null)
  const [pendingDeleteUsers, setPendingDeleteUsers] = useState<UserListEntry[]>([])

  const upsertUser = (user: UserListEntry) => {
    setUsers(current => {
      if (current.some(item => item.id === user.id)) {
        return current.map(item => (item.id === user.id ? user : item))
      }

      return [user, ...current]
    })
  }

  const requestDisableUsers = (targets: UserListEntry[]) => {
    setPendingDisableUsers(targets.filter(user => !user.disabled))
  }

  const deleteUser = (id: string) =>
    run(
      async () => {
        unwrapActionResult(await deleteUserAction(id))
        setUsers(current => current.filter(user => user.id !== id))
        setPendingDeleteUser(null)
        toast({ title: t('users.deleted'), variant: 'success' })
      },
      { key: id, failed: t('users.deleteFailed') }
    )

  const signOutUser = (id: string) =>
    run(
      async () => {
        const count = unwrapActionResult(await revokeAccountSessionsAction({ userId: id, sessionId: null }))
        setPendingSignOutUser(null)
        toast({
          title: count ? sessionsText('signedOut', { count }) : sessionsText('empty.title'),
          variant: count ? 'success' : 'info'
        })
      },
      { key: id, failed: sessionsText('someFailed') }
    )

  const setUsersDisabled = async (targets: UserListEntry[], disabled: boolean) => {
    const changedUsers = targets.filter(user => user.disabled !== disabled)
    if (changedUsers.length === 0) return
    await run(
      async () => {
        let successTitle = disabled ? t('users.selectedDisabled') : t('users.selectedEnabled')
        if (changedUsers.length === 1) successTitle = disabled ? t('users.disabled') : t('users.enabled')
        const {
          results,
          values: updatedUsers,
          succeededIds
        } = await runBulkAction(
          failureText,
          changedUsers,
          items =>
            setUsersDisabledAction(
              items.map(user => user.id),
              disabled
            ),
          { successTitle, failureTitle: t('users.updateFailed') }
        )
        setUsers(current => current.map(user => updatedUsers.get(user.id) ?? user))
        deselect(succeededIds)
        if (needsRefreshAfterBulk(results)) router.refresh()
        if (disabled) {
          setPendingDisableUsers(changedUsers.filter(user => !succeededIds.has(user.id)))
        }
      },
      { key: changedUsers.length === 1 ? changedUsers[0].id : 'bulk' }
    )
  }

  const deleteUsers = async (targets: UserListEntry[]) => {
    if (targets.length === 0) return
    await run(
      async () => {
        const { results, succeededIds: deletedIds } = await runBulkAction(
          failureText,
          targets,
          items => deleteUsersAction(items.map(user => user.id)),
          {
            successTitle: t('users.selectedDeleted'),
            failureTitle: t('users.selectedDeleteFailed')
          }
        )
        setUsers(current => current.filter(user => !deletedIds.has(user.id)))
        deselect(deletedIds)
        setPendingDeleteUsers([])
        if (needsRefreshAfterBulk(results)) router.refresh()
      },
      { key: 'bulk' }
    )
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
          busyUserId={busyUserId}
          selectedIds={selectedIds}
          setSelectedIds={setSelectedIds}
          onDelete={setPendingDeleteUser}
          onDeleteSelected={setPendingDeleteUsers}
          onDisable={requestDisableUsers}
          onEnable={targets => void setUsersDisabled(targets, false)}
          onSignOut={setPendingSignOutUser}
        />
      </section>
      <ConfirmMutationDialog
        open={pendingDisableUsers.length > 0}
        finalFocus={lastUserActionRef}
        title={
          pendingDisableUsers.length === 1
            ? t('users.disableConfirm.titleOne', { name: pendingDisableUsers[0].name })
            : t('users.disableConfirm.titleMany', { count: pendingDisableUsers.length })
        }
        description={t('users.disableConfirm.description')}
        details={
          pendingDisableUsers.length > 0
            ? {
                label: t('users.disableConfirm.showUsernames', { count: pendingDisableUsers.length }),
                content: pendingDisableUsers.map(user => user.username).join(', ')
              }
            : undefined
        }
        confirmLabel={t('users.disableConfirm.action', { count: pendingDisableUsers.length })}
        tone='warning'
        pending={busyUserId !== null}
        pendingLabel={t('users.disableConfirm.pending')}
        confirmDisabled={pendingDisableUsers.length === 0}
        onConfirm={() => void setUsersDisabled(pendingDisableUsers, true)}
        onOpenChange={isOpen => {
          if (!isOpen) setPendingDisableUsers([])
        }}
      />
      <ConfirmMutationDialog
        open={Boolean(pendingSignOutUser)}
        finalFocus={lastUserActionRef}
        title={t('users.signOutTitle', { name: pendingSignOutUser?.username ?? '' })}
        description={sessionsText('confirm.allDescription')}
        confirmLabel={sessionsText('signOutAll')}
        pending={busyUserId !== null}
        pendingLabel={sessionsText('signingOut')}
        onConfirm={() => {
          if (pendingSignOutUser) void signOutUser(pendingSignOutUser.id)
        }}
        onOpenChange={isOpen => {
          if (!isOpen) setPendingSignOutUser(null)
        }}
      />
      <ConfirmMutationDialog
        open={Boolean(pendingDeleteUser)}
        title={
          pendingDeleteUser
            ? t('users.deleteConfirm.titleOne', { name: pendingDeleteUser.username })
            : t('users.deleteConfirm.titleFallback')
        }
        description={t('users.deleteConfirm.descriptionOne')}
        confirmLabel={t('users.deleteConfirm.actionOne')}
        pending={Boolean(pendingDeleteUser && busyUserId === pendingDeleteUser.id)}
        pendingLabel={t('users.deleteConfirm.pending')}
        confirmDisabled={!pendingDeleteUser}
        onConfirm={() => {
          if (pendingDeleteUser) void deleteUser(pendingDeleteUser.id)
        }}
        onOpenChange={isOpen => {
          if (!isOpen) setPendingDeleteUser(null)
        }}
      />
      <ConfirmMutationDialog
        open={pendingDeleteUsers.length > 0}
        title={t('users.deleteConfirm.titleMany', { count: pendingDeleteUsers.length })}
        description={t('users.deleteConfirm.descriptionMany')}
        confirmLabel={t('users.deleteConfirm.actionMany')}
        pending={busyUserId === 'bulk'}
        pendingLabel={t('users.deleteConfirm.pending')}
        confirmDisabled={pendingDeleteUsers.length === 0}
        onConfirm={() => void deleteUsers(pendingDeleteUsers)}
        onOpenChange={isOpen => {
          if (!isOpen) setPendingDeleteUsers([])
        }}
      />
    </StandardPage>
  )
}

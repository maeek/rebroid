'use client'

import { useState, type ComponentProps } from 'react'
import { IconKey, IconLogout, IconTrash, IconUserCheck, IconUserOff } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { deleteUsersAction, setUsersDisabledAction } from '@/server/users/actions/bulk-account-actions'
import { deleteUserAction } from '@/server/users/actions/delete-user-action'
import { revokeAccountSessionsAction } from '@/server/users/actions/revoke-account-sessions-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { machineActionGroups, type MachineActionGroup } from '@/shared/ui/machine-actions/machine-action'
import { ResetPasswordDialog } from './reset-password-dialog'
import type { PublicUser, UserListEntry } from '@/shared/contracts/auth-user'

export type ActionUser = Pick<UserListEntry, 'id' | 'username' | 'name' | 'disabled'>

const nobody: ActionUser[] = []

/**
 * What an administrator does to accounts outside a form: each asks first where it signs people out or removes
 * something, and applies at once. The list and the page of a user share it. Render `dialogs` once.
 */
export const useUserActions = ({
  currentUserId,
  passwordMinimumLength,
  finalFocus,
  deselect,
  onUpdated,
  onDeleted
}: {
  /** The person who acts, who is warned before they sign themselves out. */
  currentUserId?: string
  passwordMinimumLength: number
  finalFocus?: ComponentProps<typeof ConfirmMutationDialog>['finalFocus']
  deselect?: (ids: ReadonlySet<string>) => void
  onUpdated: (users: ReadonlyMap<string, PublicUser>) => void
  onDeleted: (ids: ReadonlySet<string>) => void
}) => {
  const t = useTranslations('settingsUsers.users')
  const labels = useTranslations('settingsUsers.userList')
  const sessionsText = useTranslations('settingsSecurity.sessions')
  const failureText = useFailureText()
  const router = useRouter()
  const { run, pending, pendingKey } = useAction<{ id: string; switching?: boolean }>()
  const [disabling, setDisabling] = useState(nobody)
  const [deleting, setDeleting] = useState(nobody)
  const [signingOut, setSigningOut] = useState<ActionUser | null>(null)
  const [resetting, setResetting] = useState<ActionUser | null>(null)

  const setDisabled = async (targets: readonly ActionUser[], disabled: boolean) => {
    const changed = targets.filter(user => user.disabled !== disabled)
    if (changed.length === 0) return
    await run(
      async () => {
        let successTitle = disabled ? t('selectedDisabled') : t('selectedEnabled')
        if (changed.length === 1) successTitle = disabled ? t('disabled') : t('enabled')
        const { values, succeededIds } = await runBulkAction(
          failureText,
          changed,
          items =>
            setUsersDisabledAction(
              items.map(user => user.id),
              disabled
            ),
          {
            successTitle,
            failureTitle: changed.length === 1 ? t('updateFailedOne') : t('updateFailed'),
            deselect,
            refresh: router.refresh
          }
        )
        if (values.size > 0) onUpdated(values)
        if (disabled) setDisabling(changed.filter(user => !succeededIds.has(user.id)))
      },
      { key: { id: changed.length === 1 ? changed[0].id : 'bulk', switching: true } }
    )
  }

  const signOut = (user: ActionUser) =>
    run(
      async () => {
        const count = unwrapActionResult(await revokeAccountSessionsAction({ userId: user.id, sessionId: null }))
        setSigningOut(null)
        toast({
          title: count ? sessionsText('signedOut', { count }) : sessionsText('empty.title'),
          variant: count ? 'success' : 'info'
        })
        router.refresh()
      },
      { key: { id: user.id }, failed: sessionsText('someFailed') }
    )

  const deleteOne = (user: ActionUser) =>
    run(
      async () => {
        unwrapActionResult(await deleteUserAction(user.id))
        setDeleting(nobody)
        toast({ title: t('deleted'), variant: 'success' })
        onDeleted(new Set([user.id]))
      },
      { key: { id: user.id }, failed: t('deleteFailed') }
    )

  const deleteMany = (users: readonly ActionUser[]) =>
    run(
      async () => {
        const { succeededIds } = await runBulkAction(
          failureText,
          users,
          items => deleteUsersAction(items.map(user => user.id)),
          {
            successTitle: t('selectedDeleted'),
            failureTitle: t('selectedDeleteFailed'),
            deselect,
            refresh: router.refresh
          }
        )
        setDeleting(nobody)
        onDeleted(succeededIds)
      },
      { key: { id: 'bulk' } }
    )

  const askDisable = (users: readonly ActionUser[]) => setDisabling(users.filter(user => !user.disabled))
  const ownWarning = (users: readonly ActionUser[]) =>
    users.some(user => user.id === currentUserId) ? <p className='text-sm text-warning'>{t('ownWarning')}</p> : null

  return {
    pending,
    /** The id of the one account that an action works on, or `bulk`. */
    pendingKey: pendingKey?.id ?? null,
    /** While accounts are being disabled or enabled. */
    switching: pendingKey?.switching ?? false,
    askDisable,
    enable: (users: readonly ActionUser[]) => void setDisabled(users, false),
    askResetPassword: setResetting,
    askDelete: (users: readonly ActionUser[]) => setDeleting([...users]),
    groupsFor: (user: ActionUser): MachineActionGroup[] =>
      machineActionGroups({
        power: [
          user.disabled
            ? {
                id: 'enable',
                label: labels('enable'),
                icon: IconUserCheck,
                disabled: pending,
                onSelect: () => void setDisabled([user], false)
              }
            : {
                id: 'disable',
                label: labels('disable'),
                icon: IconUserOff,
                disabled: pending,
                onSelect: () => askDisable([user])
              }
        ],
        edit: [
          {
            id: 'reset-password',
            label: labels('resetPassword'),
            icon: IconKey,
            disabled: pending,
            onSelect: () => setResetting(user)
          },
          {
            id: 'sign-out',
            label: sessionsText('signOutAll'),
            icon: IconLogout,
            disabled: pending,
            onSelect: () => setSigningOut(user)
          }
        ],
        danger: [
          {
            id: 'delete',
            label: labels('delete'),
            icon: IconTrash,
            disabled: pending,
            onSelect: () => setDeleting([user])
          }
        ]
      }),
    dialogs: (
      <>
        <ConfirmMutationDialog
          open={disabling.length > 0}
          finalFocus={finalFocus}
          title={
            disabling.length === 1
              ? t('disableConfirm.titleOne', { name: disabling[0].name })
              : t('disableConfirm.titleMany', { count: disabling.length })
          }
          description={t('disableConfirm.description')}
          details={
            disabling.length > 0
              ? {
                  label: t('disableConfirm.showUsernames', { count: disabling.length }),
                  content: disabling.map(user => user.username).join(', ')
                }
              : undefined
          }
          confirmLabel={t('disableConfirm.action', { count: disabling.length })}
          tone='warning'
          pending={pending}
          pendingLabel={t('disableConfirm.pending')}
          onConfirm={() => void setDisabled(disabling, true)}
          onOpenChange={open => {
            if (!open) setDisabling(nobody)
          }}
        >
          {ownWarning(disabling)}
        </ConfirmMutationDialog>
        <ConfirmMutationDialog
          open={signingOut !== null}
          finalFocus={finalFocus}
          title={t('signOutTitle', { name: signingOut?.username ?? '' })}
          description={sessionsText('confirm.allDescription')}
          confirmLabel={sessionsText('signOutAll')}
          pending={pending}
          pendingLabel={sessionsText('signingOut')}
          onConfirm={() => {
            if (signingOut) void signOut(signingOut)
          }}
          onOpenChange={open => {
            if (!open) setSigningOut(null)
          }}
        >
          {signingOut ? ownWarning([signingOut]) : null}
        </ConfirmMutationDialog>
        <ConfirmMutationDialog
          open={deleting.length > 0}
          finalFocus={finalFocus}
          title={
            deleting.length === 1
              ? t('deleteConfirm.titleOne', { name: deleting[0].username })
              : t('deleteConfirm.titleMany', { count: deleting.length })
          }
          description={t(deleting.length === 1 ? 'deleteConfirm.descriptionOne' : 'deleteConfirm.descriptionMany')}
          confirmLabel={t(deleting.length === 1 ? 'deleteConfirm.actionOne' : 'deleteConfirm.actionMany')}
          pending={pending}
          pendingLabel={t('deleteConfirm.pending')}
          onConfirm={() => void (deleting.length === 1 ? deleteOne(deleting[0]) : deleteMany(deleting))}
          onOpenChange={open => {
            if (!open) setDeleting(nobody)
          }}
        >
          {ownWarning(deleting)}
        </ConfirmMutationDialog>
        <ResetPasswordDialog
          user={resetting}
          currentUserId={currentUserId}
          minimumLength={passwordMinimumLength}
          finalFocus={finalFocus}
          onClose={() => setResetting(null)}
          onReset={saved => {
            setResetting(null)
            onUpdated(new Map([[saved.id, saved]]))
          }}
        />
      </>
    )
  }
}

export type UserActions = ReturnType<typeof useUserActions>

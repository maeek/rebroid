'use client'

import { useState } from 'react'
import { IconTrash } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { deleteUserGroupsAction } from '@/server/users/actions/bulk-account-actions'
import { isBuiltInGroup } from '@/shared/permissions/effective-access'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { machineActionGroups, type MachineActionGroup } from '@/shared/ui/machine-actions/machine-action'
import type { UserGroup } from '@/shared/contracts/auth-user'

type ActionGroup = Pick<UserGroup, 'id' | 'name'>

const none: ActionGroup[] = []

/** Deletes groups after a question. The list and the page of a group share it. Render `dialogs` once. */
export const useGroupActions = ({
  deselect,
  onDeleted
}: {
  deselect?: (ids: ReadonlySet<string>) => void
  onDeleted: (ids: ReadonlySet<string>) => void
}) => {
  const t = useTranslations('settingsUsers.groupList')
  const router = useRouter()
  const failureText = useFailureText()
  const { run, pending } = useAction()
  const [deleting, setDeleting] = useState(none)

  const deleteGroups = (targets: readonly ActionGroup[]) =>
    run(async () => {
      const one = targets.length === 1
      const { succeededIds } = await runBulkAction(
        failureText,
        targets,
        items => deleteUserGroupsAction(items.map(group => group.id)),
        {
          successTitle: t(one ? 'deletedOne' : 'deleted'),
          failureTitle: t(one ? 'deleteFailedOne' : 'deleteFailed'),
          deselect,
          refresh: router.refresh
        }
      )
      setDeleting(none)
      if (succeededIds.size > 0) onDeleted(succeededIds)
    })

  return {
    pending,
    askDelete: (groups: readonly ActionGroup[]) => setDeleting([...groups]),
    /** Nothing for a group that comes with Rebroid, which cannot be deleted. */
    groupsFor: (group: ActionGroup): MachineActionGroup[] =>
      machineActionGroups({
        danger: [
          !isBuiltInGroup(group.id) && {
            id: 'delete',
            label: t('delete'),
            icon: IconTrash,
            disabled: pending,
            onSelect: () => setDeleting([group])
          }
        ]
      }),
    dialogs: (
      <ConfirmMutationDialog
        open={deleting.length > 0}
        title={
          deleting.length === 1
            ? t('confirm.titleOne', { name: deleting[0].name })
            : t('confirm.titleMany', { count: deleting.length })
        }
        description={t('confirm.description')}
        confirmLabel={t('confirm.action', { count: deleting.length })}
        pending={pending}
        pendingLabel={t('confirm.pending')}
        onConfirm={() => void deleteGroups(deleting)}
        onOpenChange={open => {
          if (!open) setDeleting(none)
        }}
      />
    )
  }
}

export type GroupActions = ReturnType<typeof useGroupActions>

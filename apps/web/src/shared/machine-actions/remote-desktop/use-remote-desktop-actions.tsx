'use client'

import { Fragment } from 'react'
import { IconAppWindow, IconPencil, IconPlugConnected, IconTrash } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import {
  isRemoteDesktopProtocol,
  remoteDesktopHref,
  remoteDesktopListQueryKey,
  remoteDesktopQueryKey,
  remoteDesktopViewerHref
} from '@/shared/model/machines/remote-desktop'
import {
  machineActionGroups,
  type MachineActionOptions,
  type MachineActions
} from '@/shared/ui/machine-actions/machine-action'
import { useMachineDialog } from '@/shared/ui/machine-actions/use-machine-dialog'
import { DeleteRemoteDesktopDialog } from './delete-remote-desktop-dialog'
import { EditRemoteDesktopDialog } from './edit-remote-desktop-dialog'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'
import type { RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'

type RemoteDesktopActionOptions = MachineActionOptions & {
  /** Whether the deployment has the stream relay that every connection goes through. */
  available?: boolean
}

/** What an account can do with a remote desktop: connect, edit and delete. It has no state, so no primary action. */
export const useRemoteDesktopActions = ({
  onChanged,
  onDeleted
}: {
  onChanged?: (desktop: RemoteDesktop) => void
  onDeleted?: (desktop: RemoteDesktop) => void
} = {}): MachineActions<RemoteDesktop, RemoteDesktopAbilities, RemoteDesktopActionOptions> => {
  const t = useTranslations('remoteDesktops')
  const tActions = useTranslations('sharedUi.machineActions')
  const queries = useQueryClient()
  const { shown, open, setOpen, show } = useMachineDialog<'edit' | 'delete', RemoteDesktop>()

  const onSaved = async (saved: RemoteDesktop) => {
    setOpen(false)
    // An answer that is on its way can be from before the change.
    await queries.cancelQueries({ queryKey: remoteDesktopQueryKey(saved.id) })
    queries.setQueryData(remoteDesktopQueryKey(saved.id), saved)
    void queries.invalidateQueries({ queryKey: remoteDesktopListQueryKey })
    toast({ title: t('edit.saved', { name: saved.name }), variant: 'success' })
    onChanged?.(saved)
  }

  const desktop = shown?.machine
  const about = { open, onOpenChange: setOpen }
  return {
    primaryFor: () => null,
    groupsFor: (machine, abilities, { page = false, available = true } = {}) => {
      const connects = abilities.open && available && isRemoteDesktopProtocol(machine.protocol)
      return machineActionGroups({
        open: page
          ? []
          : [
              { id: 'open', label: tActions('open'), icon: IconAppWindow, href: remoteDesktopHref(machine.id) },
              connects && {
                id: 'connect',
                label: t('connect'),
                icon: IconPlugConnected,
                href: remoteDesktopViewerHref(machine.id)
              }
            ],
        edit: [
          abilities.create && {
            id: 'edit',
            label: t('edit.action'),
            icon: IconPencil,
            onSelect: () => show('edit', machine)
          }
        ],
        danger: [
          abilities.create && {
            id: 'delete',
            label: t('delete.action'),
            icon: IconTrash,
            onSelect: () => show('delete', machine)
          }
        ]
      })
    },
    dialogs: desktop && (
      <Fragment key={shown.key}>
        {shown.id === 'edit' ? (
          <EditRemoteDesktopDialog
            {...about}
            desktop={desktop}
            onSaved={saved => void onSaved(saved)}
          />
        ) : (
          <DeleteRemoteDesktopDialog
            {...about}
            desktop={desktop}
            onDeleted={() => {
              setOpen(false)
              void queries.invalidateQueries({ queryKey: remoteDesktopListQueryKey })
              toast({ title: t('delete.deleted', { name: desktop.name }), variant: 'success' })
              onDeleted?.(desktop)
            }}
          />
        )}
      </Fragment>
    )
  }
}

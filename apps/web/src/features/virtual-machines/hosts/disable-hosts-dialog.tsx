'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import type { useHostActions } from './use-host-actions'

/** Asks before agents are turned off, in the list and on the page of one. */
export const DisableHostsDialog = ({ actions }: { actions: ReturnType<typeof useHostActions> }) => {
  const tConfirm = useTranslations('virtualMachines.hosts.disableConfirm')
  return (
    <ConfirmMutationDialog
      open={actions.confirming !== null}
      tone='warning'
      title={
        actions.confirming && actions.confirming.length > 1
          ? tConfirm('titleMany', { count: actions.confirming.length })
          : tConfirm('title', { name: actions.confirming?.[0]?.name ?? '' })
      }
      description={
        actions.confirming && actions.confirming.length > 1 ? tConfirm('descriptionMany') : tConfirm('description')
      }
      confirmLabel={tConfirm('confirm')}
      pendingLabel={tConfirm('pending')}
      onConfirm={actions.confirmDisable}
      onOpenChange={next => {
        if (!next) actions.cancelDisable()
      }}
    >
      {actions.confirming && actions.confirming.length > 1 ? (
        <ul
          aria-label={tConfirm('listLabel')}
          className='scrollbar-thin grid max-h-48 gap-1 overflow-y-auto rounded-control border border-surface-border/60 p-2 text-sm'
        >
          {actions.confirming.map(host => (
            <li
              key={host.id}
              className='truncate px-1'
            >
              {host.name}
            </li>
          ))}
        </ul>
      ) : null}
    </ConfirmMutationDialog>
  )
}

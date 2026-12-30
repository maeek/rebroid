'use client'

import { IconBan, IconListDetails, IconLockOpen, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { availableBlockScopes, entryActions, getActionExclusion } from '../model/library-grid'
import { useExclusionText } from '../model/use-exclusion-text'
import type { ApkLibraryAction, ApkLibraryEntry } from '@/shared/contracts/apk-library'

const canRun = (entries: ApkLibraryEntry[], action: ApkLibraryAction) =>
  action === 'delete'
    ? entries.some(entry => !getActionExclusion(entry, 'delete', 'sha256'))
    : availableBlockScopes(entries, action).length > 0

/** What a row of the APK library offers: the actions of its details, and those of the selection it is part of. */
export const ApkLibraryRowMenu = ({
  entry,
  selected,
  canBlock,
  canDelete,
  disabled,
  onInspect,
  onAction
}: {
  entry: ApkLibraryEntry
  /** The selection when this row is in it, otherwise empty. */
  selected: ApkLibraryEntry[]
  canBlock: boolean
  canDelete: boolean
  disabled: boolean
  /** Left out where the details are open already. */
  onInspect?: (entry: ApkLibraryEntry) => void
  onAction: (action: ApkLibraryAction, entries: ApkLibraryEntry[]) => void
}) => {
  const t = useTranslations('applications.apks.library.rowMenu')
  const tInspector = useTranslations('applications.apks.library.inspector')
  const exclusionText = useExclusionText()
  const bulk = selected.length > 1 ? selected : []
  const bulkActions = [
    ...(canBlock ? (['unblock', 'block'] as const) : []),
    ...(canDelete ? (['delete'] as const) : [])
  ].filter(action => canRun(bulk, action))
  const icons = { block: IconBan, unblock: IconLockOpen, delete: IconTrash } as const
  const offered = entryActions(entry, { canBlock, canDelete })
  const { deleteExclusion } = offered

  return (
    <>
      {bulkActions.map(action => {
        const Icon = icons[action]
        return (
          <ContextMenuItem
            key={action}
            variant={action === 'unblock' ? undefined : 'danger'}
            disabled={disabled}
            onSelect={() => onAction(action, bulk)}
          >
            <Icon className='size-4' />
            {t(`${action}Selected`, { count: bulk.length })}
          </ContextMenuItem>
        )
      })}
      {bulkActions.length ? <ContextMenuSeparator /> : null}
      {onInspect ? (
        <ContextMenuItem onSelect={() => onInspect(entry)}>
          <IconListDetails className='size-4' />
          {t('details')}
        </ContextMenuItem>
      ) : null}
      {offered.unblock ? (
        <ContextMenuItem
          disabled={disabled}
          onSelect={() => onAction('unblock', [entry])}
        >
          <IconLockOpen className='size-4' />
          {tInspector('unblock')}
        </ContextMenuItem>
      ) : null}
      {(onInspect || offered.unblock) && (offered.block || offered.delete) ? <ContextMenuSeparator /> : null}
      {offered.block ? (
        <ContextMenuItem
          variant='danger'
          disabled={disabled}
          onSelect={() => onAction('block', [entry])}
        >
          <IconBan className='size-4' />
          {tInspector('block')}
        </ContextMenuItem>
      ) : null}
      {offered.delete ? (
        <ContextMenuItem
          variant='danger'
          disabled={disabled}
          disabledReason={deleteExclusion ? exclusionText(deleteExclusion) : null}
          onSelect={() => onAction('delete', [entry])}
        >
          <IconTrash className='size-4' />
          {tInspector('delete')}
        </ContextMenuItem>
      ) : null}
    </>
  )
}

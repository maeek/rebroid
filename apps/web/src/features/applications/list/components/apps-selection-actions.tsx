'use client'

import {
  IconChevronDown,
  IconListCheck,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconDeselect,
  IconTrash
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useAppsListContext } from './apps-list-context'

/** Virtual machines selected next to the managed devices; they join Start and add their own Shut down. */
export type MachineSelectionActions = {
  canStart: boolean
  canShutdown: boolean
  startableCount: number
  shutdownableCount: number
  selectionCount: number
  allSelected: boolean
  working: boolean
  onStart: () => void
  onShutdown: () => void
  onSelectAll: () => void
  onClear: () => void
}

export function AppsSelectionActions({ machines }: { machines?: MachineSelectionActions }) {
  const {
    allSelected,
    canStart,
    canStop,
    canDelete,
    clearSelection,
    deletableSelectedCount,
    isBulkWorking,
    openBulkAction,
    selectAll,
    selectionCount,
    startableSelectedCount,
    stoppableSelectedCount
  } = useAppsListContext()
  const t = useTranslations('applications.list.selection')
  const working = isBulkWorking || machines?.working === true
  const startCount = startableSelectedCount + (machines?.startableCount ?? 0)
  const total = selectionCount + (machines?.selectionCount ?? 0)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={working}
        >
          {t('actions')}{' '}
          <IconChevronDown
            aria-hidden
            className='size-3.5'
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={t('menuLabel')}>
        {(canStart || machines?.canStart) && (
          <DropdownMenuItem
            disabled={working || startCount === 0}
            onSelect={() => {
              if (startableSelectedCount > 0) openBulkAction('start')
              machines?.onStart()
            }}
          >
            <IconPlayerPlayFilled
              aria-hidden
              className='size-4'
            />{' '}
            {t('start', { count: startCount })}
          </DropdownMenuItem>
        )}
        {canStop && (
          <DropdownMenuItem
            disabled={isBulkWorking || stoppableSelectedCount === 0}
            onSelect={() => openBulkAction('stop')}
          >
            <IconPlayerStopFilled
              aria-hidden
              className='size-4'
            />{' '}
            {t('stop', { count: stoppableSelectedCount })}
          </DropdownMenuItem>
        )}
        {machines?.canShutdown && (
          <DropdownMenuItem
            disabled={working || machines.shutdownableCount === 0}
            onSelect={machines.onShutdown}
          >
            <IconPlayerStopFilled
              aria-hidden
              className='size-4'
            />{' '}
            {t('shutdown', { count: machines.shutdownableCount })}
          </DropdownMenuItem>
        )}
        {canDelete && (
          <DropdownMenuItem
            className='text-danger'
            disabled={isBulkWorking || deletableSelectedCount === 0}
            onSelect={() => openBulkAction('delete')}
          >
            <IconTrash
              aria-hidden
              className='size-4'
            />{' '}
            {t('delete', { count: deletableSelectedCount })}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={working || (allSelected && (machines?.allSelected ?? true))}
          onSelect={() => {
            selectAll()
            machines?.onSelectAll()
          }}
        >
          <IconListCheck
            aria-hidden
            className='size-4'
          />{' '}
          {t('selectAll')}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={working || total === 0}
          onSelect={() => {
            clearSelection()
            machines?.onClear()
          }}
        >
          <IconDeselect
            aria-hidden
            className='size-4'
          />{' '}
          {t('clearSelection')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

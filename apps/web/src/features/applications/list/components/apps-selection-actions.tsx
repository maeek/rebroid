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

export function AppsSelectionActions() {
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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={isBulkWorking}
        >
          {t('actions')}{' '}
          <IconChevronDown
            aria-hidden
            className='size-3.5'
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={t('menuLabel')}>
        {canStart && (
          <DropdownMenuItem
            disabled={isBulkWorking || startableSelectedCount === 0}
            onSelect={() => openBulkAction('start')}
          >
            <IconPlayerPlayFilled
              aria-hidden
              className='size-4'
            />{' '}
            {t('start', { count: startableSelectedCount })}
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
          disabled={isBulkWorking || allSelected}
          onSelect={selectAll}
        >
          <IconListCheck
            aria-hidden
            className='size-4'
          />{' '}
          {t('selectAll')}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={isBulkWorking || selectionCount === 0}
          onSelect={clearSelection}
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

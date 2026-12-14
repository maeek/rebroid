'use client'

import {
  IconChevronDown,
  IconListCheck,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconDeselect,
  IconTrash
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useAppsListContext } from './apps-list-context'

const itemCount = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`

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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={isBulkWorking}
        >
          Actions{' '}
          <IconChevronDown
            aria-hidden
            className='size-3.5'
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label='Managed device actions'>
        {canStart && (
          <DropdownMenuItem
            disabled={isBulkWorking || startableSelectedCount === 0}
            onSelect={() => openBulkAction('start')}
          >
            <IconPlayerPlayFilled
              aria-hidden
              className='size-4'
            />{' '}
            Start {itemCount(startableSelectedCount)}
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
            Stop {itemCount(stoppableSelectedCount)}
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
            Delete {itemCount(deletableSelectedCount)}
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
          Select all
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={isBulkWorking || selectionCount === 0}
          onSelect={clearSelection}
        >
          <IconDeselect
            aria-hidden
            className='size-4'
          />{' '}
          Clear selection
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

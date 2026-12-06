import { IconColumns3 } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { Table } from '@tanstack/react-table'

export const DataGridColumnVisibilityMenu = <TData,>({
  table,
  disabled = false
}: {
  table: Table<TData>
  disabled?: boolean
}) => {
  'use no memo'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-header'
          title='Toggle columns'
          aria-label='Toggle columns'
          disabled={disabled}
        >
          <IconColumns3 className='size-4' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='end'
        className='scrollbar-thin max-h-(--available-height) overflow-y-auto overscroll-contain bg-surface-elevated'
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className='text-foreground-muted'>Visible columns</DropdownMenuLabel>
          {table
            .getAllLeafColumns()
            .filter(column => column.getCanHide())
            .map(column => (
              <DropdownMenuCheckboxItem
                key={column.id}
                className='min-h-8 touch:min-h-11'
                checked={column.getIsVisible()}
                onCheckedChange={visible => column.toggleVisibility(visible)}
              >
                {column.columnDef.meta?.label ?? column.id}
              </DropdownMenuCheckboxItem>
            ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

import { IconColumns3 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { getColumnLabel } from './data-grid-slots'
import styles from './data-grid-table.module.css'
import { setGridDensity, useGridDensity } from './use-grid-density'
import type { DataGridTable } from './data-grid-features'
import type { RowData } from '@tanstack/react-table'

/** A checkbox in a menu for each column that may be hidden. */
export const DataGridVisibleColumns = <TData extends RowData>({ table }: { table: DataGridTable<TData> }) => {
  'use no memo'

  const t = useTranslations('sharedUi.dataGrid')
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel className='text-foreground-muted'>{t('visibleColumns')}</DropdownMenuLabel>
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
            {getColumnLabel(column.columnDef) ?? column.id}
          </DropdownMenuCheckboxItem>
        ))}
    </DropdownMenuGroup>
  )
}

export const DataGridColumnVisibilityMenu = <TData extends RowData>({
  table,
  disabled = false
}: {
  table: DataGridTable<TData>
  disabled?: boolean
}) => {
  'use no memo'

  const t = useTranslations('sharedUi.dataGrid')
  const density = useGridDensity()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          className='size-7 touch:size-9'
          title={t('toggleColumns')}
          aria-label={t('toggleColumns')}
          disabled={disabled}
        >
          <IconColumns3 className='size-4' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='end'
        className='scrollbar-thin max-h-(--available-height) overflow-y-auto overscroll-contain bg-surface-elevated'
      >
        <DataGridVisibleColumns table={table} />
        <DropdownMenuSeparator className={styles.desktopOnly} />
        <DropdownMenuGroup className={styles.desktopOnly}>
          <DropdownMenuCheckboxItem
            className='min-h-8'
            checked={density === 'compact'}
            onCheckedChange={compact => setGridDensity(compact ? 'compact' : 'comfortable')}
          >
            {t('compactRows')}
          </DropdownMenuCheckboxItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

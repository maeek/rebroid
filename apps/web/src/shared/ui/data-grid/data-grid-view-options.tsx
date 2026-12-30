import type { ComponentProps } from 'react'
import { IconAdjustmentsHorizontal } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { DataGridVisibleColumns } from './data-grid-column-visibility'
import { getColumnLabel } from './data-grid-slots'
import { useSelectAll } from './use-select-all'
import type { DataGridTable } from './data-grid-features'
import type { RowData } from '@tanstack/react-table'

const itemClassName = 'min-h-8 touch:min-h-11'

/** The button alone, which holds the menu's place in the toolbar until the grid is there to fill it. */
export const DataGridViewOptionsButton = (props: ComponentProps<typeof Button>) => {
  const t = useTranslations('sharedUi.dataGrid.view')
  return (
    <Button
      type='button'
      variant='ghost'
      size='icon-md'
      title={t('options')}
      aria-label={t('options')}
      {...props}
    >
      <IconAdjustmentsHorizontal
        aria-hidden
        className='size-4'
      />
    </Button>
  )
}

const ViewOptionItems = <TData extends RowData>({ table }: { table: DataGridTable<TData> }) => {
  // The table instance is stable while its sorting and columns change in place.
  'use no memo'

  const t = useTranslations('sharedUi.dataGrid.view')
  const selectAll = useSelectAll({ table })
  const columns = table.getAllLeafColumns()
  const sortable = columns.filter(column => column.getCanSort())
  const sorted = sortable.find(column => column.getIsSorted())
  return (
    <>
      {selectAll ? (
        <>
          <DropdownMenuCheckboxItem
            className={itemClassName}
            checked={selectAll.checked}
            disabled={selectAll.disabled}
            onCheckedChange={selectAll.onCheckedChange}
          >
            {selectAll.label}
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
        </>
      ) : null}
      <DropdownMenuRadioGroup
        value={sorted?.id ?? ''}
        onValueChange={(id: string) => {
          if (id !== sorted?.id) table.getColumn(id)?.toggleSorting()
        }}
      >
        <DropdownMenuLabel className='text-foreground-muted'>{t('sortBy')}</DropdownMenuLabel>
        {sortable.map(column => (
          <DropdownMenuRadioItem
            key={column.id}
            value={column.id}
            closeOnClick={false}
            className={itemClassName}
          >
            {getColumnLabel(column.columnDef) ?? column.id}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuRadioGroup
        value={sorted?.getIsSorted() || ''}
        disabled={!sorted}
        onValueChange={(direction: string) => sorted?.toggleSorting(direction === 'desc')}
      >
        <DropdownMenuLabel className='text-foreground-muted'>{t('direction')}</DropdownMenuLabel>
        {(['asc', 'desc'] as const).map(direction => (
          <DropdownMenuRadioItem
            key={direction}
            value={direction}
            closeOnClick={false}
            className={itemClassName}
          >
            {t(direction)}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      {columns.some(column => column.getCanHide()) ? (
        <>
          <DropdownMenuSeparator />
          <DataGridVisibleColumns table={table} />
        </>
      ) : null}
    </>
  )
}

/** What the header of the table offers, for the tiles, which have no header: selecting all, sorting and the columns. */
export const DataGridViewOptions = <TData extends RowData>({
  table,
  disabled
}: {
  table: DataGridTable<TData>
  disabled: boolean
}) => {
  'use no memo'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <DataGridViewOptionsButton disabled={disabled} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='end'
        className='scrollbar-thin max-h-(--available-height) overflow-y-auto overscroll-contain bg-surface-elevated'
      >
        <ViewOptionItems table={table} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

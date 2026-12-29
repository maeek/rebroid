import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { DataGridHeaderContext } from './data-grid-features'
import type { RowData } from '@tanstack/react-table'

/** Selects every row the grid shows. Nothing for a grid without selection, or with more rows than may be selected. */
export const useSelectAll = <TData extends RowData>({
  table
}: Pick<DataGridHeaderContext<TData, unknown>, 'table'>) => {
  // The table instance is stable while its rows and selection change in place.
  'use no memo'

  const t = useTranslations('sharedUi.dataGrid')
  const { selection, selectAllLabel } = table.options.meta?.gridSelection ?? {}
  const rows = table.getRowModel().rows
  const canSelectId = selection?.canSelectId
  const selectedIds = selection?.selectedIds
  const ids = useMemo(() => rows.map(row => row.id).filter(id => canSelectId?.(id) !== false), [rows, canSelectId])
  const selectedCount = useMemo(() => {
    if (!selectedIds?.size) return 0
    return ids.reduce((count, id) => count + Number(selectedIds.has(id)), 0)
  }, [ids, selectedIds])
  if (!selection) return null
  if (ids.length > (selection.selectAllLimit ?? selection.maxSelected ?? Infinity)) return null
  const checked = ids.length > 0 && selectedCount === ids.length
  return {
    label: selectAllLabel ?? t('selectPage'),
    checked,
    indeterminate: !checked && selectedCount > 0,
    disabled: selection.disabled || ids.length === 0,
    onCheckedChange: (next: boolean) => {
      if (selection.disabled) return
      const selected = new Set(selection.selectedIds)
      for (const id of ids) {
        if (next) selected.add(id)
        else selected.delete(id)
      }
      selection.onSelectedIdsChange(selected)
    }
  }
}

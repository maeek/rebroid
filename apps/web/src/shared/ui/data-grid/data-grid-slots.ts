import type { DataGridColumnMeta } from './data-grid-features'
import type { RowData } from '@tanstack/react-table'

type CompactSlot = NonNullable<DataGridColumnMeta<RowData, unknown>['compactSlot']>

const mobileSlots: Record<NonNullable<DataGridColumnMeta<RowData, unknown>['mobile']>, CompactSlot | undefined> = {
  title: 'title',
  subtitle: 'details',
  trailing: 'status',
  hidden: undefined
}

/** The narrow-layout slot for a column, from `compactSlot` or its `mobile` placement. */
export const getCompactSlot = <TData extends RowData, TValue>(meta: DataGridColumnMeta<TData, TValue> | undefined) =>
  meta?.compactSlot ?? (meta?.mobile ? mobileSlots[meta.mobile] : undefined)

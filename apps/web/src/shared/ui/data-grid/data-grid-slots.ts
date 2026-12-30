import type { DataGridColumnDef, DataGridColumnMeta } from './data-grid-features'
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

/** What a column is called outside of its header: `meta.label`, or else the header when that is plain text. */
export const getColumnLabel = <TData extends RowData, TValue>({
  header,
  meta
}: Pick<DataGridColumnDef<TData, TValue>, 'header' | 'meta'>): string | undefined => {
  if (meta?.label !== undefined) return meta.label ?? undefined
  return typeof header === 'string' && header ? header : undefined
}

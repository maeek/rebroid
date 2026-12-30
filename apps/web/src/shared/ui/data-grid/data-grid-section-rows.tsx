import type { Ref } from 'react'
import { TableHead, TableRow } from '@/components/ui/table'
import styles from './data-grid-table.module.css'

/** Where a row stands in a windowed grid, which measures the rows it draws. */
export type WindowedRow = { ref: Ref<HTMLTableRowElement>; index: number; ariaRowIndex: number }

/** Stands in for the rows of a windowed grid that are not drawn. */
export const DataGridSpacerRow = ({ height, colSpan }: { height: number; colSpan: number }) =>
  height > 0 ? (
    <tr
      className={styles.virtualSpacer}
      aria-hidden='true'
    >
      <td
        colSpan={colSpan}
        style={{ height }}
      />
    </tr>
  ) : null

export const DataGridGroupRow = ({
  label,
  count,
  colSpan,
  settingsLayout,
  windowedRow
}: {
  label: string
  /** Left out while the rows load. */
  count: number | undefined
  colSpan: number
  settingsLayout: boolean
  windowedRow?: WindowedRow
}) => (
  <TableRow
    ref={windowedRow?.ref}
    data-index={windowedRow?.index}
    aria-rowindex={windowedRow?.ariaRowIndex}
    role={settingsLayout ? 'row' : undefined}
    className='border-b-0 hover:bg-transparent'
  >
    <TableHead
      role={settingsLayout ? 'rowheader' : undefined}
      scope='rowgroup'
      colSpan={colSpan}
      className='h-auto px-4 pt-5 pb-1.5 text-xs font-medium tracking-wide text-foreground-muted touch:text-sm'
    >
      {label}
      {count === undefined ? null : (
        <span
          aria-hidden
          className='ms-2 inline-flex min-w-5 items-center justify-center rounded-full bg-control px-1.5 py-px text-2xs leading-4 tabular-nums text-foreground-muted'
        >
          {count.toLocaleString()}
        </span>
      )}
    </TableHead>
  </TableRow>
)

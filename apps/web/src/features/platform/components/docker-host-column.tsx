import type { PlatformTranslator } from './platform-translator'
import type { OnDockerHost } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

/** The host of each row, for a list that covers more than one. */
export const createDockerHostColumn = <Row extends object>(
  t: PlatformTranslator
): DataGridColumnDef<OnDockerHost<Row>> => ({
  id: 'host',
  accessorFn: row => row.hostName,
  header: t('hosts.column'),
  size: 160,
  enableSorting: false,
  meta: { label: t('hosts.column'), mobile: 'subtitle', skeleton: { kind: 'text', width: 'w-20' } },
  cell: ({ row }) => <span className='truncate text-sm text-foreground-muted'>{row.original.hostName}</span>
})

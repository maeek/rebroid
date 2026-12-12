import { formatBytes } from '@/lib/format-bytes'
import { apkAudienceLabels } from './catalog-audience'
import type { ApkChoice } from '@/shared/contracts/apk-library'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

export const catalogColumns: DataGridColumnDef<ApkChoice>[] = [
  {
    id: 'apk',
    header: 'APK',
    size: 280,
    enableHiding: false,
    meta: { compactSlot: 'title', label: 'APK', skeleton: { kind: 'stacked' } },
    cell: ({ row: { original: apk } }) => (
      <div
        className='grid min-w-0 gap-1'
        translate='no'
      >
        <span className='truncate font-medium text-primary'>{apk.displayName ?? apk.originalName}</span>
        <span className='truncate text-xs text-foreground-muted'>{apk.packageName}</span>
      </div>
    )
  },
  {
    id: 'file',
    header: 'File',
    size: 250,
    meta: { compactSlot: 'details', label: 'File' },
    cell: ({ row: { original: apk } }) => (
      <div
        className='grid min-w-0 gap-1'
        translate='no'
      >
        <span className='truncate'>{apk.originalName}</span>
        <code className='text-xs text-foreground-muted'>{apk.sha256.slice(0, 12)}</code>
      </div>
    )
  },
  {
    id: 'scope',
    header: 'Availability',
    size: 144,
    meta: { compactSlot: 'status', label: 'Availability' },
    cell: ({ row }) => apkAudienceLabels[row.original.isShared ? 'shared' : 'account']
  },
  {
    id: 'size',
    header: 'Size',
    size: 92,
    meta: { label: 'Size' },
    cell: ({ row }) => formatBytes(row.original.sizeBytes)
  }
]

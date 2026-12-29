import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import type { ApkChoice } from '@/shared/contracts/apk-library'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

export const useCatalogColumns = (): DataGridColumnDef<ApkChoice>[] => {
  const t = useTranslations('applications.apks.catalog.columns')
  const tAudience = useTranslations('applications.apks.audience')
  const formatters = useFormatters()
  return useMemo(
    () => [
      {
        id: 'apk',
        header: t('apk'),
        size: 280,
        enableHiding: false,
        meta: { compactSlot: 'title', label: t('apk'), skeleton: { kind: 'stacked', tile: true } },
        cell: ({ row: { original: apk } }) => (
          <ResourceNameCell type='apk'>
            <div
              className='grid min-w-0 gap-1'
              translate='no'
            >
              <span className='truncate font-medium text-primary'>{apk.displayName ?? apk.originalName}</span>
              <span className='truncate text-xs text-foreground-muted'>{apk.packageName}</span>
            </div>
          </ResourceNameCell>
        )
      },
      {
        id: 'file',
        header: t('file'),
        size: 250,
        meta: { compactSlot: 'details', label: t('file') },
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
        header: t('availability'),
        size: 144,
        meta: { compactSlot: 'status', label: t('availability') },
        cell: ({ row }) => tAudience(row.original.isShared ? 'shared' : 'account')
      },
      {
        id: 'size',
        header: t('size'),
        size: 92,
        meta: { label: t('size') },
        cell: ({ row }) => formatters.bytes(row.original.sizeBytes)
      }
    ],
    [t, tAudience, formatters]
  )
}

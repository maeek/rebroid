import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { DataGridEmpty, DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { entryLabel } from '../model/library-grid'
import type { ApkLibraryEntry } from '@/shared/contracts/apk-library'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

export const useApkLibraryColumns = (): DataGridColumnDef<ApkLibraryEntry>[] => {
  const t = useTranslations('applications.apks.library.columns')
  const tStatus = useTranslations('applications.apks.status')
  const formatters = useFormatters()
  return useMemo(
    () => [
      {
        id: 'apk',
        header: t('apk'),
        size: 360,
        enableHiding: false,
        meta: { compactSlot: 'title', label: t('apk'), skeleton: { kind: 'stacked', tile: true } },
        cell: ({ row: { original: entry } }) => (
          <ResourceNameCell type='apk'>
            <div className={`grid min-w-0 gap-1 ${styles.settingsStack}`}>
              <div className='flex min-w-0 items-center gap-2'>
                <span
                  translate='no'
                  className='truncate font-medium text-primary'
                >
                  {entryLabel(entry)}
                </span>
                {entry.isShared ? (
                  <Badge
                    variant='info'
                    className='shrink-0'
                  >
                    {t('shared')}
                  </Badge>
                ) : null}
              </div>
              {entry.packageName && entry.sha256 ? (
                <span
                  translate='no'
                  className='truncate font-mono text-xs text-foreground-muted'
                >
                  {entry.packageName}
                </span>
              ) : null}
            </div>
          </ResourceNameCell>
        )
      },
      {
        id: 'status',
        header: t('status'),
        size: 112,
        meta: { compactSlot: 'status', label: t('status'), skeleton: { kind: 'badge' } },
        cell: ({ row }) =>
          row.original.rules.length ? (
            <DataGridStatus tone='danger'>{tStatus('blocked')}</DataGridStatus>
          ) : (
            <DataGridStatus tone='success'>{tStatus('ready')}</DataGridStatus>
          )
      },
      {
        id: 'uploads',
        header: t('uploads'),
        size: 96,
        meta: { label: t('uploads') },
        cell: ({ row }) => <span className='tabular-nums'>{formatters.number(row.original.uploads)}</span>
      },
      {
        id: 'usage',
        header: t('usedBy'),
        size: 120,
        meta: { compactSlot: 'details', label: t('usedBy') },
        cell: ({ row: { original: entry } }) => {
          const count = entry.apps.length
          return (
            <>
              <span className={styles.settingsWideOnly}>
                {entry.sizeBytes === null ? <DataGridEmpty /> : t('usage', { count })}
              </span>
              <span className={cn(styles.settingsOnly, 'text-xs text-foreground-muted tabular-nums')}>
                {entry.sizeBytes === null
                  ? t('fileRemoved')
                  : t('compactUsage', { size: formatters.bytes(entry.sizeBytes), count })}
              </span>
            </>
          )
        }
      },
      {
        id: 'size',
        header: t('onDisk'),
        size: 144,
        meta: { label: t('onDisk') },
        cell: ({ row: { original: entry } }) => (
          <span className='tabular-nums'>
            {entry.sizeBytes === null ? t('fileRemoved') : formatters.bytes(entry.sizeBytes)}
          </span>
        )
      }
    ],
    [t, tStatus, formatters]
  )
}

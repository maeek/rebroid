'use client'

import { useState } from 'react'
import { IconDownload, IconFile, IconPencil, IconTrash } from '@tabler/icons-react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { useFormatters } from '@/lib/use-formatters'
import { runtimeFileCanPreview, runtimeFileEntryDetail } from './downloads-tools-section-model'
import type { ApplicationRuntimeFile } from '@/shared/contracts/application'

export const RuntimeFileInspector = ({
  appId,
  canManageFiles,
  entry,
  downloading,
  onDelete,
  onDownload,
  onRename
}: {
  appId: string
  canManageFiles: boolean
  entry: ApplicationRuntimeFile
  downloading: boolean
  onDelete: (entry: ApplicationRuntimeFile) => void
  onDownload: (entry: ApplicationRuntimeFile) => void
  onRename: (entry: ApplicationRuntimeFile) => void
}) => {
  const t = useTranslations('viewer.files')
  const locale = useLocale()
  const formatters = useFormatters()
  const previewKey = `${entry.path}\n${entry.modifiedAt ?? ''}`
  // A preview failure belongs to one file version; another file or a newer version tries again.
  const [failedPreviewKey, setFailedPreviewKey] = useState<string | null>(null)
  const previewFailed = failedPreviewKey === previewKey
  const canPreview = runtimeFileCanPreview(entry)
  const query = new URLSearchParams({ path: entry.path, modifiedAt: entry.modifiedAt ?? '' })
  const previewUrl = `/api/bff/devices/${encodeURIComponent(appId)}/runtime/files/preview?${query.toString()}`

  return (
    <div className='grid gap-5'>
      <div>
        <h3 className='break-all text-lg font-medium'>{entry.name}</h3>
        <p className='mt-1 text-xs text-foreground-muted'>
          {entry.type === 'directory' ? t('folder') : t('inspector.fileDetails')}
        </p>
      </div>

      {canPreview && !previewFailed ? (
        <div className='relative aspect-video overflow-hidden rounded-control border border-surface-border/60 bg-surface-band'>
          <Image
            fill
            unoptimized
            sizes='320px'
            src={previewUrl}
            alt={t('inspector.previewAlt', { name: entry.name })}
            className='object-contain'
            onError={() => setFailedPreviewKey(previewKey)}
          />
        </div>
      ) : (
        <div className='flex aspect-video items-center justify-center rounded-control border border-surface-border/60 bg-surface-band text-foreground-muted'>
          <IconFile className='size-14' />
        </div>
      )}

      <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm'>
        <dt className='text-foreground-muted'>{t('inspector.path')}</dt>
        <dd className='break-all text-right'>{entry.path}</dd>
        <dt className='text-foreground-muted'>{t('inspector.type')}</dt>
        <dd className='text-right'>{entry.type === 'directory' ? t('folder') : t('inspector.file')}</dd>
        <dt className='text-foreground-muted'>{t('inspector.size')}</dt>
        <dd className='text-right'>{runtimeFileEntryDetail(t, entry, locale)}</dd>
        <dt className='text-foreground-muted'>{t('inspector.modified')}</dt>
        <dd className='text-right'>{formatters.dateTime(entry.modifiedAt, t('inspector.unknown'))}</dd>
      </dl>

      <div className='grid gap-2 [&_button]:min-h-11'>
        {entry.type === 'file' ? (
          <MutationButton
            type='button'
            className='w-full'
            pending={downloading}
            pendingLabel={t('preparingDownload')}
            onClick={() => onDownload(entry)}
          >
            <IconDownload className='size-4' />
            {t('download')}
          </MutationButton>
        ) : null}
        {canManageFiles ? (
          <div className='grid grid-cols-2 gap-2'>
            <Button
              type='button'
              variant='outline'
              onClick={() => onRename(entry)}
            >
              <IconPencil className='size-4' />
              {t('rename.submit')}
            </Button>
            <Button
              type='button'
              variant='danger'
              onClick={() => onDelete(entry)}
            >
              <IconTrash className='size-4' />
              {t('deleteAction')}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}

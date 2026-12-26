'use client'

import { useState } from 'react'
import { IconArrowUp, IconFile, IconFolder, IconRefresh, IconUpload } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { RowActionButton } from '@/components/ui/row-actions'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { formatBytes } from '@/lib/format-bytes'
import { useFormatters } from '@/lib/use-formatters'
import { StateView } from '@/shared/ui/state-view'
import type { MachineFile, MachineFiles } from '@rebroid/core/contracts/machine-files'

/** Where the files of a machine come from. Paths are below the folder it shares, and that folder itself is empty. */
export type MachineFileSource = {
  /** The name of the shared folder. */
  root: string
  queryKey: readonly string[]
  list: (path: string, signal: AbortSignal) => Promise<MachineFiles>
  /** The address that saves a file. */
  downloadHref: (path: string) => string
}

const childOf = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)
const parentOf = (folder: string) => folder.split('/').slice(0, -1).join('/')

/** The files of a machine beside its screen: opens folders, saves files in the browser and sends new ones. */
export const MachineFilesPanel = ({
  source,
  revision,
  uploading,
  onUpload
}: {
  source: MachineFileSource
  /** Another number reads the folder again, as after an upload. */
  revision: number
  /** How many files are on their way. */
  uploading: number
  /** Lets the person choose files for the open folder. Null while the machine takes none. */
  onUpload: ((folder: string) => void) | null
}) => {
  const t = useTranslations('sharedUi.machineFiles')
  const locale = useLocale()
  const formatters = useFormatters()
  const failureText = useFailureText()
  const [folder, setFolder] = useState('')
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: [...source.queryKey, folder, revision],
    queryFn: ({ signal }) => source.list(folder, signal),
    // The same folder stays while it is read again, and never stands for another one.
    placeholderData: (previous, query) => (query?.queryKey.at(-2) === folder ? previous : undefined),
    gcTime: 0,
    staleTime: 0,
    retry: false
  })

  const detailOf = ({ bytes, modifiedAt }: MachineFile) =>
    [
      bytes === null ? null : formatBytes(bytes, { precision: 'compact', locale }),
      modifiedAt && formatters.dateTime(modifiedAt)
    ]
      .filter(Boolean)
      .join(' · ')

  const row = (entry: MachineFile) => {
    const path = childOf(folder, entry.name)
    const isFolder = entry.kind === 'folder'
    const Icon = isFolder ? IconFolder : IconFile
    const content = (
      <>
        <Icon
          aria-hidden
          className={isFolder ? 'size-4 text-primary' : 'size-4 text-foreground-muted'}
        />
        <span className='grid min-w-0 flex-1 text-left'>
          <span
            className='truncate'
            title={entry.name}
          >
            {entry.name}
          </span>
          <span className='truncate text-xs font-normal text-foreground-muted'>{detailOf(entry)}</span>
        </span>
      </>
    )
    const className = 'h-auto min-h-10 w-full min-w-0 justify-start gap-2 px-2 py-1'
    return (
      <li key={entry.name}>
        {isFolder ? (
          <Button
            type='button'
            variant='ghost'
            className={className}
            aria-label={t('openFolder', { name: entry.name })}
            onClick={() => setFolder(path)}
          >
            {content}
          </Button>
        ) : (
          <Button
            asChild
            variant='ghost'
            className={className}
          >
            <a
              href={source.downloadHref(path)}
              download={entry.name}
              aria-label={t('download', { name: entry.name })}
            >
              {content}
            </a>
          </Button>
        )}
      </li>
    )
  }

  const body = () => {
    if (error)
      return (
        <StateView
          scope='grid'
          kind='error'
          title={t('failed')}
          description={failureText.message(error)}
          actions={[{ label: t('retry'), onClick: () => void refetch(), retry: true, pending: isFetching }]}
        />
      )
    if (!data)
      return (
        <div
          role='status'
          aria-label={t('loading')}
          className='grid gap-1'
        >
          {[0, 1, 2].map(index => (
            <Skeleton
              key={index}
              className='h-10'
            />
          ))}
        </div>
      )
    if (data.entries.length === 0) return <p className='py-8 text-center text-sm text-foreground-muted'>{t('empty')}</p>
    return (
      <>
        <ul className='-mx-2 grid max-h-72 overflow-y-auto overscroll-contain'>{data.entries.map(row)}</ul>
        {data.truncated ? (
          <p className='text-xs text-foreground-muted'>{t('truncated', { count: data.entries.length })}</p>
        ) : null}
      </>
    )
  }

  return (
    <div className='grid min-w-0 gap-3'>
      <div className='flex min-w-0 items-center gap-1'>
        {folder ? (
          <RowActionButton
            label={t('up')}
            onClick={() => setFolder(parentOf(folder))}
          >
            <IconArrowUp className='size-4' />
          </RowActionButton>
        ) : null}
        <span
          className='min-w-0 flex-1 truncate text-sm font-medium'
          title={childOf(source.root, folder)}
        >
          {folder ? folder.split('/').at(-1) : source.root}
        </span>
        <RowActionButton
          label={t('refresh')}
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <IconRefresh className='size-4' />
        </RowActionButton>
        {onUpload ? (
          <MutationButton
            type='button'
            size='sm'
            variant='secondary'
            pending={uploading > 0}
            pendingLabel={t('uploading', { count: uploading })}
            onClick={() => onUpload(folder)}
          >
            <IconUpload className='size-4' />
            {t('upload')}
          </MutationButton>
        ) : null}
      </div>
      {body()}
    </div>
  )
}

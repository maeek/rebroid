'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { MachineFileBrowser, MachineFileUpload } from '@/shared/ui/machine-files/machine-file-browser'
import { StateView } from '@/shared/ui/state-view'
import { workspaceFileSource } from './workspace-file-source'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

/** The files of a container, or why they cannot be opened. They need no open screen. */
export const ContainerFilesSection = ({
  workspace: { id, state, files },
  canControl
}: {
  workspace: Pick<ContainerWorkspace, 'files' | 'id' | 'state'>
  canControl: boolean
}) => {
  const t = useTranslations('containerWorkspaces')
  const source = useMemo(() => {
    const { upload, ...reading } = workspaceFileSource(id)
    return files.uploads ? { ...reading, upload } : reading
  }, [files.uploads, id])
  const unavailable = (title: string, description: string) => (
    <StateView
      scope='section'
      kind='unavailable'
      artwork='files'
      title={title}
      description={description}
    />
  )

  if (!canControl) return unavailable(t('files.noAccess.title'), t('files.noAccess.description'))
  if (!files.uploads && !files.downloads) return unavailable(t('files.off.title'), t('files.off.description'))
  if (state === 'unknown') return unavailable(t('page.stage.unknown.title'), t('page.stage.unknown.description'))
  if (state === 'starting') return unavailable(t('files.starting.title'), t('files.starting.description'))
  if (state !== 'running') return unavailable(t('files.notRunning.title'), t('files.notRunning.description'))
  if (!files.downloads)
    return (
      <MachineFileUpload
        key={id}
        source={source}
        description={t('files.noDownloads')}
      />
    )
  return (
    <div className='grid min-w-0 gap-4'>
      {files.uploads ? null : <p className='text-sm text-foreground-muted'>{t('files.noUploads')}</p>}
      <MachineFileBrowser source={source} />
    </div>
  )
}

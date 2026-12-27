'use client'

import { useTranslations } from 'next-intl'
import { resolveRuntimeFileAccess } from '@/shared/permissions/runtime-files'
import { FileBrowser } from '@/shared/ui/file-browser/file-browser'
import { StateView } from '@/shared/ui/state-view'
import { useRuntimeFileSource } from './use-runtime-file-source'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { PermissionMap } from '@/shared/permissions/permissions'

export const DownloadsToolsSection = ({ app, permissions }: { app: AppDefinition; permissions: PermissionMap }) => {
  const t = useTranslations('viewer.files')
  const { canTransferFiles, canManageFiles } = resolveRuntimeFileAccess(permissions)
  if (!canTransferFiles) return null
  if (app.status !== 'running')
    return (
      <StateView
        scope='grid'
        kind='unavailable'
        title={t('unavailable.title')}
        description={t('unavailable.description')}
      />
    )
  return (
    <RuntimeFiles
      appId={app.id}
      scope={JSON.stringify([app.id, app.containerId, app.lastStartedAt, app.profileMode, app.profileName])}
      canManageFiles={canManageFiles}
    />
  )
}

const RuntimeFiles = (props: Parameters<typeof useRuntimeFileSource>[0]) => (
  <FileBrowser source={useRuntimeFileSource(props)} />
)

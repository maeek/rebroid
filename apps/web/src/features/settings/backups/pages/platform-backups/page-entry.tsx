import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { BackupsPage } from '../../backups-page'
import { loadPlatformBackupsPageData } from './page-data.server'

export async function PlatformBackupsPageEntry() {
  const result = await loadPlatformBackupsPageData()

  if (!result.ok) {
    return (
      <PlatformRouteUnavailable
        requestId={result.requestId}
        title='Backups'
        description='Back up accounts, devices, workflows and settings to a file on the host, and download it.'
        section={{ label: 'Administration' }}
      />
    )
  }

  return (
    <BackupsPage
      files={result.data.files}
      jobs={result.data.jobs}
      restoreResult={result.data.restoreResult}
    />
  )
}

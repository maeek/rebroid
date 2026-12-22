import { PlatformBackupsPageEntry } from '@/features/settings/backups/pages/platform-backups/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/system/backups')

export default function BackupsRoute() {
  return <PlatformBackupsPageEntry />
}

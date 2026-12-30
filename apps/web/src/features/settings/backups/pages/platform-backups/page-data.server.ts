import { runSafeAction } from '@/server/actions/safe-action'
import { loadBackupsOverview } from '@/server/backups/backups-service'

export const loadPlatformBackupsPageData = () =>
  runSafeAction(loadBackupsOverview, { fallbackMessage: 'Could not load backups.', logLabel: 'Load backups' })

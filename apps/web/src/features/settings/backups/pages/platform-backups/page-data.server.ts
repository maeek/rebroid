import { runSafeAction } from '@/server/actions/safe-action'
import { loadBackupsOverview } from '@/server/backups/backups-service'
import { readHosts } from '@/server/orchestrator/virtual-machines/reads'

export const loadPlatformBackupsPageData = () =>
  runSafeAction(loadBackupsOverview, { fallbackMessage: 'Could not load backups.', logLabel: 'Load backups' })

/** The kinds of virtual machine host there are. An unreadable host list is the same as none: the page still loads. */
export const loadHostKinds = async () => {
  try {
    return [...new Set((await readHosts()).map(host => host.kind))]
  } catch {
    return []
  }
}

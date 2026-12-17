import { runSafeAction } from '@/server/actions/safe-action'
import { loadBackupsOverview } from '@/server/backups/backups-service'
import { readHosts } from '@/server/orchestrator/virtual-machines/reads'

export const loadPlatformBackupsPageData = () =>
  runSafeAction(loadBackupsOverview, { fallbackMessage: 'Could not load backups.', logLabel: 'Load backups' })

/** Whether a remote virtual machine host exists. An unreadable host list is the same as none: the page still loads. */
export const loadRemoteHostExists = async () => {
  try {
    return (await readHosts()).some(host => host.kind === 'ssh')
  } catch {
    return false
  }
}

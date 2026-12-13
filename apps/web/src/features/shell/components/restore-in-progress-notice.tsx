'use client'

import { Notice } from '@/components/ui/notice'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import type { ConsoleRestoreStatus } from '@/shared/contracts/backups'

// The orchestrator answers from memory, so this is the cheapest poll every console can run.
const restoreStatusIntervalMs = 15_000

/**
 * Tells every signed-in console that an administrator started a restore, which stops devices, restarts
 * Rebroid and signs everyone out. The last answer stays on screen while Rebroid restarts and stops answering.
 */
export const RestoreInProgressNotice = ({ polling }: { polling: boolean }) => {
  const { data } = usePollingQuery<ConsoleRestoreStatus>(
    'shell:restore-status',
    ({ signal }) => getBff<ConsoleRestoreStatus>('/api/bff/shell/restore-status', signal),
    { enabled: polling, intervalMs: restoreStatusIntervalMs }
  )
  if (data?.state !== 'quiescing' && data?.state !== 'restarting') return null
  return (
    <div className='px-(--page-inline-gutter) pt-3'>
      <Notice
        tone='warning'
        live='assertive'
        title='Rebroid is restoring a backup'
        description={
          data.state === 'quiescing'
            ? 'Devices are stopping, then Rebroid restarts. The restore signs everyone out, so save your work now.'
            : 'Rebroid is restarting to apply the backup. The restore signs everyone out; sign in again when it is back.'
        }
      />
    </div>
  )
}

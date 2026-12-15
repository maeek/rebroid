'use client'

import { useTranslations } from 'next-intl'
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
  const t = useTranslations('shell.restore')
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
        title={t('title')}
        description={data.state === 'quiescing' ? t('quiescing') : t('restarting')}
      />
    </div>
  )
}

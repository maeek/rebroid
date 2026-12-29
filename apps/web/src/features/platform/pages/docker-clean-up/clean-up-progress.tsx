'use client'

import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { removedCount } from './clean-up-amounts'
import type { DockerCleanUpRun } from '@rebroid/core/contracts/docker-clean-up'

/** How far the clean-up is, and what came of it. */
export const CleanUpProgress = ({ run }: { run: DockerCleanUpRun }) => {
  const t = useTranslations('platformCleanUp.run')
  const removed = removedCount(run)
  if (run.state === 'running')
    return (
      <div
        role='status'
        className='grid gap-2 text-sm'
      >
        <p>{t('progress', { removed, chosen: run.chosen })}</p>
        <OperationProgress
          label={t('progressTitle')}
          value={(removed / Math.max(run.chosen, 1)) * 100}
        />
      </div>
    )
  const kept = run.chosen - removed
  const failed = run.state === 'failed'
  return (
    <Notice
      tone={failed ? 'danger' : 'success'}
      title={t(failed ? 'failedTitle' : 'finishedTitle')}
      description={[
        t('removed', { count: removed }),
        ...(failed ? [t('failedHelp')] : []),
        ...(!failed && kept > 0 ? [t('kept', { count: kept })] : [])
      ].join(' ')}
    />
  )
}

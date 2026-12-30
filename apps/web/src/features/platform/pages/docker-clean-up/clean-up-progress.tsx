'use client'

import { useTranslations } from 'next-intl'
import { OperationProgress } from '@/components/ui/operation-progress'
import { removedCount } from './clean-up-amounts'
import type { DockerCleanUpRun } from '@rebroid/core/contracts/docker-clean-up'

/** How far a running clean-up is. */
export const CleanUpProgress = ({ run }: { run: DockerCleanUpRun }) => {
  const t = useTranslations('platformCleanUp.run')
  const removed = removedCount(run)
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
}

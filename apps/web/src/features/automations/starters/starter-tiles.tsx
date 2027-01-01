'use client'

import {
  IconArchive,
  IconCamera,
  IconDeviceMobileCheck,
  IconPhotoX,
  IconRefresh,
  IconServerSpark,
  type Icon
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { JobTile, JobTiles } from './job-tile'
import type { StarterId } from './workflow-starters'

const icons: Record<StarterId, Icon> = {
  backup: IconArchive,
  snapshot: IconCamera,
  updateContainer: IconRefresh,
  testBuild: IconDeviceMobileCheck,
  freshMachine: IconServerSpark,
  cleanImages: IconPhotoX
}

export type OfferedStarter = {
  id: StarterId
  /** The administrator does not let schedules do this, so for now it runs by hand only. */
  notScheduled?: true
}

/** The common jobs. Each opens the editor with its workflow, or puts it into the open one. */
export const StarterTiles = ({
  starters,
  canChangeLimits,
  onPick
}: {
  starters: readonly OfferedStarter[]
  canChangeLimits: boolean
  onPick?: (id: StarterId) => void
}) => {
  const t = useTranslations('workflowStarters')
  const note = (notScheduled: boolean) => {
    if (!notScheduled) return undefined
    if (!canChangeLimits) return t('limit.ask')
    return t.rich('limit.change', {
      link: chunks => (
        <Link
          href={pagePath('/automations/schedules/limits')}
          className='relative z-10 text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        >
          {chunks}
        </Link>
      )
    })
  }
  return (
    <JobTiles label={t('title')}>
      {starters.map(({ id, notScheduled = false }) => {
        const shared = {
          icon: icons[id],
          title: t(`starter.${id}.title`),
          detail: t(`starter.${id}.description`),
          note: note(notScheduled)
        }
        return onPick ? (
          <JobTile
            key={id}
            {...shared}
            onSelect={() => onPick(id)}
          />
        ) : (
          <JobTile
            key={id}
            {...shared}
            href={withQuery(pagePath('/automations/workflows/new'), { starter: id })}
          />
        )
      })}
    </JobTiles>
  )
}

'use client'

import { useTranslations } from 'next-intl'
import { HostName } from '@/shared/ui/host-name'
import type { ZoneDirectory } from '@/shared/contracts/zones'
import type { ZoneLoss } from '@/shared/model/zones/zone-access'

const shownPeople = 5

/** Who can no longer start machines on which agents. Every dialog that takes something out of a zone shows it. */
export const ZoneLosses = ({ losses, hosts }: { losses: readonly ZoneLoss[]; hosts: ZoneDirectory['hosts'] }) => {
  const t = useTranslations('zones.losses')
  return (
    <ul
      aria-label={t('label')}
      className='scrollbar-thin grid max-h-56 gap-3 overflow-y-auto rounded-control border border-surface-border/60 p-3 text-sm'
    >
      {losses.map(({ hostId, people }) => {
        const names = people.slice(0, shownPeople).map(({ name }) => name)
        const rest = people.length - names.length
        return (
          <li
            key={hostId}
            className='grid min-w-0 gap-0.5'
          >
            <HostName
              hostId={hostId}
              name={hosts.find(({ id }) => id === hostId)?.name ?? hostId}
            />
            <span className='[overflow-wrap:anywhere]'>
              {rest > 0 ? t('more', { names: names.join(', '), count: rest }) : names.join(', ')}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

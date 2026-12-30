'use client'

import { IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Surface } from '@/components/ui/surface'
import { shortImageReference } from '@/shared/model/runtime-image/image-display-name'
import { HostName } from '@/shared/ui/host-name'
import type { FollowedImagePull } from './use-runtime-image-pull'
import type { DockerHostsRead } from '@/shared/contracts/platform'

const PullLine = ({ pull, hosts }: { pull: FollowedImagePull; hosts: DockerHostsRead['hosts'] }) => {
  const t = useTranslations('platform.imagePull')
  const host = hosts.length > 1 ? hosts.find(({ id }) => id === pull.hostId) : undefined
  return (
    <li className='flex min-w-0 items-center gap-x-3 px-4 py-2 text-sm'>
      <IconLoader2
        aria-hidden='true'
        className='size-4 shrink-0 text-foreground-muted motion-safe:animate-spin'
      />
      <div
        role='status'
        className='flex min-w-0 flex-1 flex-wrap gap-x-3 [overflow-wrap:anywhere]'
      >
        <span className='font-medium text-foreground'>{shortImageReference(pull.image)}</span>
        {host ? (
          <HostName
            hostId={host.id}
            name={host.name}
          />
        ) : null}
        <span className='text-foreground-muted'>{pull.stale ? t('stale') : t(`phase.${pull.phase}`)}</span>
      </div>
    </li>
  )
}

/** The pulls that run, one line each. A toast says how each one ended. */
export const RuntimeImagePullList = ({
  pulls,
  hosts
}: {
  pulls: FollowedImagePull[]
  /** Every host. A pull names its own when there are several. */
  hosts: DockerHostsRead['hosts']
}) => {
  const t = useTranslations('platform.imagePull')
  if (pulls.length === 0) return null
  return (
    <Surface level='band'>
      <ul
        aria-label={t('listLabel')}
        className='divide-y divide-surface-border/50'
      >
        {pulls.map(pull => (
          <PullLine
            key={pull.key}
            pull={pull}
            hosts={hosts}
          />
        ))}
      </ul>
    </Surface>
  )
}

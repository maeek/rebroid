'use client'

import { IconAlertTriangle, IconCircleCheck, IconLoader2, IconX } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { RowActionButton } from '@/components/ui/row-actions'
import { Surface } from '@/components/ui/surface'
import { shortImageReference } from '@/shared/model/runtime-image/image-display-name'
import { HostName } from '@/shared/ui/host-name'
import { buildContainersGridHref } from './runtime-containers-section-model'
import { useImagePullFailure } from './runtime-image-pull-notice'
import type { FollowedImagePull, RuntimeImagePulls } from './use-runtime-image-pull'
import type { DockerHostsRead } from '@/shared/contracts/platform'

const PullIcon = ({ phase }: Pick<FollowedImagePull, 'phase'>) => {
  if (phase === 'failed') return <IconAlertTriangle className='text-danger' />
  if (phase === 'pulled') return <IconCircleCheck className='text-success' />
  return <IconLoader2 className='text-foreground-muted motion-safe:animate-spin' />
}

const PullLine = ({
  pull,
  hosts,
  onRetry,
  onDismiss
}: {
  pull: FollowedImagePull
  hosts: DockerHostsRead['hosts']
  onRetry: () => void
  onDismiss: () => void
}) => {
  const t = useTranslations('platform.imagePull')
  const tCommon = useTranslations('common.actions')
  const describeFailure = useImagePullFailure()
  const { hostId, phase, stale, oldContainers, job } = pull
  const failure = pull.failure && describeFailure(pull.failure)
  const ended = phase === 'failed' || phase === 'pulled'
  const name = shortImageReference(pull.image)
  const host = hosts.length > 1 ? hosts.find(({ id }) => id === hostId) : undefined

  let text = t(`phase.${phase}`)
  if (stale) text = t('stale')
  if (failure)
    text = [
      `${failure.title}.`,
      failure.description,
      pull.failure?.requestId ? t('requestId', { id: pull.failure.requestId }) : null
    ]
      .filter(Boolean)
      .join(' ')
  if (oldContainers > 0) text = t('oldContainers', { count: oldContainers })

  return (
    <li className='flex min-w-0 flex-wrap items-center gap-x-3 px-4 py-2 text-sm'>
      <span
        aria-hidden='true'
        className='shrink-0 [&_svg]:size-4'
      >
        <PullIcon phase={phase} />
      </span>
      <div
        role={failure ? 'alert' : 'status'}
        className='flex min-w-0 flex-1 basis-40 flex-wrap gap-x-3 [overflow-wrap:anywhere]'
      >
        <span className='font-medium text-foreground'>{name}</span>
        {host ? (
          <HostName
            hostId={host.id}
            name={host.name}
          />
        ) : null}
        <span className='text-foreground-muted'>{text}</span>
      </div>
      {ended ? (
        <div className='ms-auto flex shrink-0 items-center gap-1'>
          {failure && !failure.unconfirmed ? (
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={onRetry}
            >
              {tCommon('retry')}
            </Button>
          ) : null}
          {oldContainers > 0 && job?.replacesId ? (
            <Button
              asChild
              size='sm'
              variant='outline'
            >
              <Link href={buildContainersGridHref({ gridQuery: {}, patch: { image: job.replacesId, host: host?.id } })}>
                {t('showContainers')}
              </Link>
            </Button>
          ) : null}
          <RowActionButton
            label={t('dismiss', { name })}
            onClick={onDismiss}
          >
            <IconX className='size-4' />
          </RowActionButton>
        </div>
      ) : null}
    </li>
  )
}

/** The pulls that run or left something to do, one line each. */
export const RuntimeImagePullList = ({
  pulls: { pulls, pull: start, dismiss },
  hosts
}: {
  pulls: Pick<RuntimeImagePulls, 'pulls' | 'pull' | 'dismiss'>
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
            onRetry={() => void start(pull)}
            onDismiss={() => dismiss(pull.key)}
          />
        ))}
      </ul>
    </Surface>
  )
}

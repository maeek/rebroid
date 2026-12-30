'use client'

import type { ComponentProps, ReactNode } from 'react'
import { IconDots, IconPlayerPlayFilled, IconPlayerStopFilled, IconRefresh } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ContainerStateBadge } from '@/features/platform/components/runtime-containers-table-parts'
import {
  splitHeadingActions,
  useContainerActionGroups,
  type ContainerActionHandlers
} from '@/features/platform/components/use-container-action-groups'
import { containerResourcePage, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { containerRef } from '@/shared/model/workflows/machine-refs'
import { HostName } from '@/shared/ui/host-name'
import { MachineActionsMenu } from '@/shared/ui/machine-actions/machine-action-menus'
import { MachineRunMark } from '@/shared/ui/machine-state/machine-run-mark'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { useContainerDetailContext, useContainerDetailControllerContext } from './container-detail-context'
import { containerChanges } from './container-detail-utils'
import { useUptime } from './use-uptime'
import type { PlatformContainerDetails } from '@/shared/contracts/platform'

type Container = PlatformContainerDetails['container']

const ContainerActions = ({
  container,
  ownService,
  busy,
  handlers
}: {
  container: Container & { hostId: string }
  ownService: boolean
  busy: boolean
  handlers: ContainerActionHandlers
}) => {
  const t = useTranslations('platformDetails.container.header')
  const groupsFor = useContainerActionGroups()
  const row = { ...container, ownService }
  const { buttons, menu } = splitHeadingActions(groupsFor(row, { busy, page: true, ...handlers }))
  const power = buttons.some(({ id }) => id !== 'restart')

  return (
    <div className='flex flex-wrap items-center gap-2'>
      {buttons.map(({ id, icon: Icon, label, href, disabled, onSelect }) =>
        href ? (
          <Button
            key={id}
            asChild
            variant='secondary'
          >
            <Link href={href}>
              <Icon className='size-4' />
              {label}
            </Link>
          </Button>
        ) : (
          <Button
            key={id}
            type='button'
            variant='secondary'
            disabled={disabled}
            onClick={onSelect}
          >
            <Icon className='size-4' />
            {label}
          </Button>
        )
      )}
      {/* One that Docker can neither start nor stop now, such as while it is removed. */}
      {power || ownService ? null : <DisabledStop />}
      <MachineActionsMenu
        name={container.names[0] ?? container.shortId}
        groups={menu}
        trigger={<MoreButton label={t('moreActions')} />}
      />
    </div>
  )
}

const DisabledStop = () => {
  const t = useTranslations('common.actions')
  return (
    <Button
      type='button'
      variant='secondary'
      disabled
    >
      <IconPlayerStopFilled className='size-4' />
      {t('stop')}
    </Button>
  )
}

const MoreButton = ({ label, ...props }: { label: string } & ComponentProps<typeof Button>) => (
  <Button
    type='button'
    variant='secondary'
    size='icon-md'
    aria-label={label}
    className='aria-expanded:bg-control-border aria-expanded:hover:bg-control-border'
    {...props}
  >
    <IconDots
      aria-hidden
      className='size-4'
    />
  </Button>
)

/** Before the container is read: what an earlier visit knew of it, with nothing to choose yet. */
const WaitingActions = ({ container }: { container?: Container }) => {
  const t = useTranslations('platformDetails.container.header')
  const tCommon = useTranslations('common.actions')
  const changes = container ? containerChanges(container) : null
  return (
    <div className='flex flex-wrap items-center gap-2'>
      {changes?.restart ? (
        <Button
          type='button'
          variant='secondary'
          disabled
        >
          <IconRefresh className='size-4' />
          {tCommon('restart')}
        </Button>
      ) : null}
      {changes?.start || changes?.unpause ? (
        <Button
          type='button'
          variant='secondary'
          disabled
        >
          <IconPlayerPlayFilled className='size-4' />
          {changes.unpause ? t('resume') : tCommon('start')}
        </Button>
      ) : (
        <DisabledStop />
      )}
      <MoreButton
        label={t('moreActions')}
        disabled
      />
    </div>
  )
}

export const ContainerResourceHeader = ({ view }: { view: ContainerResourceView }) => {
  const { container, access, hostId, hostName, startedAt } = useContainerDetailContext()
  const { actions, handlers, renameTo, job } = useContainerDetailControllerContext()
  const ownService = access?.ownService ?? false
  return (
    <ContainerResourceHeading
      view={view}
      container={container}
      hostId={hostId}
      hostName={hostName}
      startedAt={startedAt}
      onRename={ownService ? undefined : renameTo}
      actions={
        <ContainerActions
          container={{ ...container, hostId }}
          ownService={ownService}
          busy={actions.busyId !== null || job !== undefined}
          handlers={handlers}
        />
      }
    />
  )
}

export const ContainerResourceHeading = ({
  view,
  container,
  hostId,
  hostName = null,
  startedAt = null,
  onRename,
  actions
}: {
  view: ContainerResourceView
  container?: Container
  hostId?: string
  hostName?: string | null
  startedAt?: string | null
  onRename?: (name: string) => Promise<void>
  actions?: ReactNode
}) => {
  const t = useTranslations('platformDetails')
  const uptime = useUptime(startedAt, isContainerRunning(container))
  const name = container?.names[0] ?? container?.shortId
  return (
    <PageHeader
      page={containerResourcePage(view)}
      title={name ?? <PageTitleSkeleton />}
      onRename={onRename}
      nameMaxLength={128}
      leading={
        <ResourceTile
          type='container'
          size='page'
        />
      }
      resource={name && hostName ? `${name} · ${hostName}` : undefined}
      badges={
        <>
          {!container ? <Skeleton className='h-5 w-24' /> : null}
          {container ? <ContainerStateBadge state={container.state} /> : null}
          {container && hostId ? (
            <MachineRunMark
              machine={containerRef({ ...container, hostId })}
              linked
            />
          ) : null}
          {container?.managed ? <Badge variant='success'>{t('container.header.managed')}</Badge> : null}
        </>
      }
      meta={
        <span className='inline-flex flex-wrap gap-x-2'>
          {hostId && hostName ? (
            <HostName
              hostId={hostId}
              name={hostName}
              linked
            />
          ) : null}
          <span className='font-mono'>{container?.shortId ?? <Skeleton className='h-4 w-24' />}</span>
          {uptime ? <span>{`· ${t('container.header.uptime', { uptime })}`}</span> : null}
        </span>
      }
      actions={actions ?? <WaitingActions container={container} />}
    />
  )
}

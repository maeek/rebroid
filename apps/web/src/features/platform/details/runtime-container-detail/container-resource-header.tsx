'use client'

import { useEffect, useState, type ReactNode } from 'react'
import {
  IconBolt,
  IconCircleArrowUp,
  IconCursorText,
  IconDeviceMobile,
  IconDots,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconRefresh,
  IconTrash
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { canStartPlatformContainer } from '@/features/platform/components/runtime-containers-section-model'
import { ContainerStateBadge } from '@/features/platform/components/runtime-containers-table-parts'
import { useFormatters } from '@/lib/use-formatters'
import { containerResourcePage, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { useContainerDetailContext, useContainerDetailControllerContext } from './container-detail-context'
import { containerChanges, type ContainerInstantAction, type ContainerPendingAction } from './container-detail-utils'
import type { PlatformContainerDetails } from '@/shared/contracts/platform'

type Container = PlatformContainerDetails['container']

/**
 * Rendered after mount so the server and the first client paint agree; then ticks once a minute, so it shows whole
 * minutes only. Not the shared minute clock: that one is floored to wall-clock minutes, not to the container start.
 */
const useUptime = (startedAt: string | null, running: boolean) => {
  const formatters = useFormatters()
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    if (!running || !startedAt) return
    const tick = () => setNow(Date.now())
    tick()
    const timer = setInterval(tick, 60_000)
    return () => clearInterval(timer)
  }, [running, startedAt])
  const started = startedAt ? Date.parse(startedAt) : Number.NaN
  return running && now !== null && !Number.isNaN(started) ? formatters.uptime(now - started, 'minutes') : null
}

const ContainerPowerAction = ({
  container,
  resumable,
  busy,
  onAction,
  onInstantAction
}: {
  container?: Container
  resumable: boolean
  busy: boolean
  onAction?: (action: ContainerPendingAction) => void
  onInstantAction?: (action: ContainerInstantAction) => void
}) => {
  const t = useTranslations('platformDetails.container.header')
  const tCommon = useTranslations('common.actions')
  const running = isContainerRunning(container)
  const instantAction = resumable ? 'unpause' : 'start'
  if (resumable || (container && canStartPlatformContainer(container))) {
    return (
      <Button
        type='button'
        variant='secondary'
        disabled={!onInstantAction || busy}
        onClick={() => onInstantAction?.(instantAction)}
      >
        <IconPlayerPlayFilled className='size-4' />
        {resumable ? t('resume') : tCommon('start')}
      </Button>
    )
  }
  if (!running && container?.applicationId) {
    return (
      <Button
        asChild
        variant='secondary'
      >
        <Link href={resourceMachineHref(container.labels, container.applicationId)}>
          <IconDeviceMobile className='size-4' />
          {t('startFromDevice')}
        </Link>
      </Button>
    )
  }
  return (
    <Button
      type='button'
      variant='secondary'
      disabled={!onAction || !running || busy}
      onClick={() => onAction?.('stop')}
    >
      <IconPlayerStopFilled className='size-4' />
      {tCommon('stop')}
    </Button>
  )
}

const ContainerActions = ({
  container,
  ownService = false,
  busy = false,
  onAction,
  onInstantAction,
  onRename
}: {
  container?: Container
  ownService?: boolean
  busy?: boolean
  onAction?: (action: ContainerPendingAction) => void
  onInstantAction?: (action: ContainerInstantAction) => void
  onRename?: () => void
}) => {
  const t = useTranslations('platformDetails.container.header')
  const tCommon = useTranslations('common.actions')
  const changes = container ? containerChanges({ ...container, ownService }) : null
  const restart = changes?.restart

  return (
    <div className='flex flex-wrap items-center gap-2'>
      {restart ? (
        <Button
          type='button'
          variant='secondary'
          disabled={!onAction || busy}
          onClick={() => onAction?.(restart)}
        >
          <IconRefresh className='size-4' />
          {tCommon('restart')}
        </Button>
      ) : null}
      <ContainerPowerAction
        container={container}
        resumable={changes?.unpause ?? false}
        busy={busy}
        onAction={onAction}
        onInstantAction={onInstantAction}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type='button'
            variant='secondary'
            size='icon-md'
            disabled={!onAction}
            aria-label={t('moreActions')}
            className='aria-expanded:bg-control-border aria-expanded:hover:bg-control-border'
          >
            <IconDots
              aria-hidden
              className='size-4'
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align='end'
          className='min-w-44'
        >
          {changes?.pause ? (
            <DropdownMenuItem
              className='gap-2'
              disabled={busy}
              onSelect={() => onInstantAction?.('pause')}
            >
              <IconPlayerPauseFilled className='size-4' />
              {t('pause')}
            </DropdownMenuItem>
          ) : null}
          {changes?.update ? (
            <DropdownMenuItem
              className='gap-2'
              disabled={busy}
              onSelect={() => onAction?.('update')}
            >
              <IconCircleArrowUp className='size-4' />
              {t('update')}
            </DropdownMenuItem>
          ) : null}
          {changes?.rename ? (
            <DropdownMenuItem
              className='gap-2'
              disabled={busy}
              onSelect={onRename}
            >
              <IconCursorText className='size-4' />
              {t('rename')}
            </DropdownMenuItem>
          ) : null}
          {changes?.pause || changes?.update || changes?.rename ? <DropdownMenuSeparator /> : null}
          {changes?.kill ? (
            <DropdownMenuItem
              className='gap-2 text-danger'
              disabled={busy}
              onSelect={() => onAction?.('kill')}
            >
              <IconBolt className='size-4' />
              {t('kill')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            className='gap-2 text-danger'
            onSelect={() => onAction?.('remove')}
          >
            <IconTrash className='size-4' />
            {tCommon('remove')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export const ContainerResourceHeader = ({ view }: { view: ContainerResourceView }) => {
  const { container, access, hostName, startedAt } = useContainerDetailContext()
  const { setPendingAction, runInstantAction, rename, isActing, updatePhase } = useContainerDetailControllerContext()
  return (
    <ContainerResourceHeading
      view={view}
      container={container}
      hostName={hostName}
      startedAt={startedAt}
      actions={
        <ContainerActions
          container={container}
          ownService={access?.ownService}
          busy={isActing || updatePhase !== undefined}
          onAction={setPendingAction}
          onInstantAction={action => void runInstantAction(action)}
          onRename={rename}
        />
      }
    />
  )
}

export const ContainerResourceHeading = ({
  view,
  container,
  hostName = null,
  startedAt = null,
  actions
}: {
  view: ContainerResourceView
  container?: Container
  hostName?: string | null
  startedAt?: string | null
  actions?: ReactNode
}) => {
  const t = useTranslations('platformDetails')
  const uptime = useUptime(startedAt, isContainerRunning(container))
  const name = container?.names[0] ?? container?.shortId
  return (
    <PageHeader
      page={containerResourcePage(view)}
      title={name ?? <PageTitleSkeleton />}
      resource={name && hostName ? `${name} · ${hostName}` : undefined}
      badges={
        <>
          {!container ? <Skeleton className='h-5 w-24' /> : null}
          {container ? <ContainerStateBadge state={container.state} /> : null}
          {container?.managed ? <Badge variant='success'>{t('container.header.managed')}</Badge> : null}
        </>
      }
      meta={
        <span className='inline-flex flex-wrap gap-x-2'>
          <span className='font-mono'>{container?.shortId ?? <Skeleton className='h-4 w-24' />}</span>
          {uptime ? <span>{`· ${t('container.header.uptime', { uptime })}`}</span> : null}
        </span>
      }
      actions={actions ?? <ContainerActions />}
    />
  )
}

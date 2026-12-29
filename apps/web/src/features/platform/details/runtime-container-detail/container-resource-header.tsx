'use client'

import type { ReactNode } from 'react'
import {
  IconBolt,
  IconCircleArrowUp,
  IconCopyPlus,
  IconCursorText,
  IconDots,
  IconPencil,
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
import {
  containerEditHref,
  containerResourcePage,
  type ContainerResourceView
} from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { isWorkspaceResource, resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import { HostName } from '@/shared/ui/host-name'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { useContainerDetailContext, useContainerDetailControllerContext } from './container-detail-context'
import { containerChanges, type ContainerInstantAction, type ContainerPendingAction } from './container-detail-utils'
import { useUptime } from './use-uptime'
import type { PlatformContainerDetails } from '@/shared/contracts/platform'

type Container = PlatformContainerDetails['container']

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
    const MachineIcon = resourceIcons[isWorkspaceResource(container.labels) ? 'workspace' : 'androidDevice']
    return (
      <Button
        asChild
        variant='secondary'
      >
        <Link href={resourceMachineHref(container.labels, container.applicationId)}>
          <MachineIcon className='size-4' />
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
  hostId,
  ownService = false,
  busy = false,
  onAction,
  onInstantAction,
  onRename,
  onDuplicate
}: {
  container?: Container
  hostId?: string
  ownService?: boolean
  busy?: boolean
  onAction?: (action: ContainerPendingAction) => void
  onInstantAction?: (action: ContainerInstantAction) => void
  onRename?: () => void
  onDuplicate?: () => void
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
          {changes?.edit && container && hostId ? (
            <DropdownMenuItem
              asChild
              className='gap-2'
              disabled={busy}
            >
              <Link href={containerEditHref({ hostId, id: container.id })}>
                <IconPencil className='size-4' />
                {t('edit')}
              </Link>
            </DropdownMenuItem>
          ) : null}
          {changes?.duplicate ? (
            <DropdownMenuItem
              className='gap-2'
              disabled={busy}
              onSelect={onDuplicate}
            >
              <IconCopyPlus className='size-4' />
              {t('duplicate')}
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
          {changes?.pause || changes?.rename ? <DropdownMenuSeparator /> : null}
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
  const { container, access, hostId, hostName, startedAt } = useContainerDetailContext()
  const { setPendingAction, runInstantAction, rename, renameTo, duplicate, isActing, job } =
    useContainerDetailControllerContext()
  return (
    <ContainerResourceHeading
      view={view}
      container={container}
      hostId={hostId}
      hostName={hostName}
      startedAt={startedAt}
      onRename={access?.ownService ? undefined : renameTo}
      actions={
        <ContainerActions
          container={container}
          hostId={hostId}
          ownService={access?.ownService}
          busy={isActing || job !== undefined}
          onAction={setPendingAction}
          onInstantAction={action => void runInstantAction(action)}
          onRename={rename}
          onDuplicate={duplicate}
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
          {container?.managed ? <Badge variant='success'>{t('container.header.managed')}</Badge> : null}
        </>
      }
      meta={
        <span className='inline-flex flex-wrap gap-x-2'>
          {hostId && hostName ? (
            <HostName
              hostId={hostId}
              name={hostName}
            />
          ) : null}
          <span className='font-mono'>{container?.shortId ?? <Skeleton className='h-4 w-24' />}</span>
          {uptime ? <span>{`· ${t('container.header.uptime', { uptime })}`}</span> : null}
        </span>
      }
      actions={
        actions ?? (
          <ContainerActions
            container={container}
            ownService={Boolean(container?.ownService)}
          />
        )
      }
    />
  )
}

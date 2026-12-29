'use client'

import type { ReactNode } from 'react'
import {
  IconActivity,
  IconBolt,
  IconCircleArrowUp,
  IconCopyPlus,
  IconCursorText,
  IconEye,
  IconFileText,
  IconPencil,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconRefresh,
  IconTerminal2,
  IconTrash
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { containerEditHref, containerResourceHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { isWorkspaceResource, resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import {
  containerChanges,
  type ContainerInstantAction,
  type ContainerPendingAction
} from '../details/runtime-container-detail/container-detail-utils'
import { canStartPlatformContainer } from './runtime-containers-section-model'
import type { PlatformContainer } from '@/shared/contracts/platform'

/** Every action of a container's page, for its row. `children` are what the list itself adds, such as Detach. */
export const ContainerMenu = ({
  container,
  busy,
  children,
  onInstantAction,
  onAction,
  onRename,
  onDuplicate
}: {
  container: PlatformContainer & { hostId: string }
  busy: boolean
  children?: ReactNode
  onInstantAction: (action: ContainerInstantAction) => void
  onAction: (action: ContainerPendingAction) => void
  onRename: () => void
  onDuplicate: () => void
}) => {
  const t = useTranslations('platform')
  const tViews = useTranslations('platformDetails.navigation.views')
  const tHeader = useTranslations('platformDetails.container.header')
  const tCommon = useTranslations('common.actions')
  const running = isContainerRunning(container)
  const { restart, pause, unpause, update, kill, rename, edit, duplicate } = containerChanges(container)
  const machineHref =
    container.applicationId && !container.orphaned
      ? resourceMachineHref(container.labels, container.applicationId)
      : null
  const MachineIcon = resourceIcons[isWorkspaceResource(container.labels) ? 'workspace' : 'androidDevice']
  return (
    <>
      <ContextMenuItem asChild>
        <Link href={containerResourceHref(container)}>
          <IconEye className='size-4' />
          {t('inventory.details')}
        </Link>
      </ContextMenuItem>
      <ContextMenuItem asChild>
        <Link href={containerResourceHref(container, 'logs')}>
          <IconFileText className='size-4' />
          {tViews('logs')}
        </Link>
      </ContextMenuItem>
      {running ? (
        <ContextMenuItem asChild>
          <Link href={containerResourceHref(container, 'processes')}>
            <IconActivity className='size-4' />
            {tViews('processes')}
          </Link>
        </ContextMenuItem>
      ) : null}
      {running && isLocalDockerHost(container.hostId) && !container.ownService ? (
        <ContextMenuItem asChild>
          <Link href={containerResourceHref(container, 'terminal')}>
            <IconTerminal2 className='size-4' />
            {tViews('terminal')}
          </Link>
        </ContextMenuItem>
      ) : null}
      {machineHref ? (
        <ContextMenuItem asChild>
          <Link href={machineHref}>
            <MachineIcon className='size-4' />
            {running ? t('inventory.openApplication') : t('containers.startFromDevice')}
          </Link>
        </ContextMenuItem>
      ) : null}
      {canStartPlatformContainer(container) ? (
        <ContextMenuItem
          disabled={busy}
          onSelect={() => onInstantAction('start')}
        >
          <IconPlayerPlayFilled className='size-4' />
          {tCommon('start')}
        </ContextMenuItem>
      ) : null}
      {unpause ? (
        <ContextMenuItem
          disabled={busy}
          onSelect={() => onInstantAction('unpause')}
        >
          <IconPlayerPlayFilled className='size-4' />
          {tHeader('resume')}
        </ContextMenuItem>
      ) : null}
      {restart ? (
        <ContextMenuItem
          disabled={busy}
          onSelect={() => onAction(restart)}
        >
          <IconRefresh className='size-4' />
          {tCommon('restart')}
        </ContextMenuItem>
      ) : null}
      {running ? (
        <ContextMenuItem
          disabled={busy}
          onSelect={() => onAction('stop')}
        >
          <IconPlayerStopFilled className='size-4' />
          {tCommon('stop')}
        </ContextMenuItem>
      ) : null}
      {pause ? (
        <ContextMenuItem
          disabled={busy}
          onSelect={() => onInstantAction('pause')}
        >
          <IconPlayerPauseFilled className='size-4' />
          {tHeader('pause')}
        </ContextMenuItem>
      ) : null}
      {update ? (
        <ContextMenuItem
          disabled={busy}
          onSelect={() => onAction('update')}
        >
          <IconCircleArrowUp className='size-4' />
          {tHeader('update')}
        </ContextMenuItem>
      ) : null}
      {edit ? (
        <ContextMenuItem
          asChild
          disabled={busy}
        >
          <Link href={containerEditHref(container)}>
            <IconPencil className='size-4' />
            {tHeader('edit')}
          </Link>
        </ContextMenuItem>
      ) : null}
      {duplicate ? (
        <ContextMenuItem
          disabled={busy}
          onSelect={onDuplicate}
        >
          <IconCopyPlus className='size-4' />
          {tHeader('duplicate')}
        </ContextMenuItem>
      ) : null}
      {rename ? (
        <ContextMenuItem
          disabled={busy}
          onSelect={onRename}
        >
          <IconCursorText className='size-4' />
          {tHeader('rename')}
        </ContextMenuItem>
      ) : null}
      {children}
      <ContextMenuSeparator />
      {kill ? (
        <ContextMenuItem
          variant='danger'
          disabled={busy}
          onSelect={() => onAction('kill')}
        >
          <IconBolt className='size-4' />
          {tHeader('kill')}
        </ContextMenuItem>
      ) : null}
      <ContextMenuItem
        variant='danger'
        disabled={busy}
        onSelect={() => onAction('remove')}
      >
        <IconTrash className='size-4' />
        {tCommon('remove')}
      </ContextMenuItem>
    </>
  )
}

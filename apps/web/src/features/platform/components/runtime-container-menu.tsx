'use client'

import type { ReactNode } from 'react'
import {
  IconDeviceMobile,
  IconEye,
  IconFileText,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconRefresh,
  IconTerminal2,
  IconTrash
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import {
  canRestartThroughDevice,
  type ContainerPendingAction
} from '../details/runtime-container-detail/container-detail-utils'
import { canStartPlatformContainer } from './runtime-containers-section-model'
import type { PlatformContainer } from '@/shared/contracts/platform'

/** Every action of a container's page, for its row. `children` are what the list itself adds, such as Detach. */
export const ContainerMenu = ({
  container,
  busy,
  children,
  onStart,
  onAction
}: {
  container: PlatformContainer & { hostId: string }
  busy: boolean
  children?: ReactNode
  onStart: () => void
  onAction: (action: ContainerPendingAction) => void
}) => {
  const t = useTranslations('platform')
  const tViews = useTranslations('platformDetails.navigation.views')
  const tCommon = useTranslations('common.actions')
  const running = isContainerRunning(container)
  const machineHref =
    container.applicationId && !container.orphaned
      ? resourceMachineHref(container.labels, container.applicationId)
      : null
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
      {running && isLocalDockerHost(container.hostId) ? (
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
            <IconDeviceMobile className='size-4' />
            {running ? t('inventory.openApplication') : t('containers.startFromDevice')}
          </Link>
        </ContextMenuItem>
      ) : null}
      {canStartPlatformContainer(container) ? (
        <ContextMenuItem
          disabled={busy}
          onSelect={onStart}
        >
          <IconPlayerPlayFilled className='size-4' />
          {tCommon('start')}
        </ContextMenuItem>
      ) : null}
      {canRestartThroughDevice(container) ? (
        <ContextMenuItem
          disabled={busy}
          onSelect={() => onAction('restart')}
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
      {children}
      <ContextMenuSeparator />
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

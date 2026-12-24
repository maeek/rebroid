'use client'

import { useTranslations } from 'next-intl'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { cn } from '@/lib/utils'
import { containerResourceHref, networkHref } from '@/shared/model/container-resource-href'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { DataGridId, DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { createDockerHostColumn } from './docker-host-column'
import { ResourceFlagPill } from './resource-flag-pill'
import { imageHref } from './runtime-images-section-model'
import type { PlatformTranslator } from './platform-translator'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const stateTone = (state: string): BadgeTone => {
  if (state === 'running') return 'success'
  if (state === 'exited' || state === 'dead') return 'danger'
  if (state === 'paused' || state === 'restarting') return 'warning'
  return 'neutral'
}

const ContainerNameCell = ({
  container,
  showManaged,
  className
}: {
  container: OnDockerHost<PlatformContainer>
  showManaged: boolean
  className?: string
}) => {
  const t = useTranslations('platform')
  const name = container.names[0] ?? container.shortId

  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <div className='flex min-w-0 items-center gap-2'>
        <Tooltip>
          <TooltipTrigger asChild>
            <ResourceLink
              href={containerResourceHref(container)}
              className='block min-w-0 whitespace-normal break-words font-medium'
            >
              {name}
            </ResourceLink>
          </TooltipTrigger>
          <TooltipContent className='max-w-sm break-all'>{name}</TooltipContent>
        </Tooltip>
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <DataGridId
          value={container.id}
          display={container.shortId}
          label={t('containers.copyId')}
        />
        <Visible when={showManaged && container.managed}>
          <ResourceFlagPill tone='primary'>{t('inventory.flags.managed')}</ResourceFlagPill>
        </Visible>
        <Visible when={container.orphaned}>
          <ResourceFlagPill tone='danger'>{t('inventory.flags.orphaned')}</ResourceFlagPill>
        </Visible>
      </div>
    </div>
  )
}

/** Docker's state word in the active language; a state Docker adds later shows as reported. */
const useContainerStateLabel = () => {
  const t = useTranslations('platform.containers')
  return (state: string) => t('state', { state })
}

/** The container state as a dot and a word, for grid cells. */
export const ContainerStateStatus = ({ state }: { state: string }) => {
  const stateLabel = useContainerStateLabel()
  return (
    <DataGridStatus
      tone={stateTone(state)}
      pulse={state === 'restarting'}
      className='capitalize'
    >
      {stateLabel(state)}
    </DataGridStatus>
  )
}

export const ContainerStateBadge = ({ state }: { state: string }) => {
  const stateLabel = useContainerStateLabel()
  return (
    <Badge
      variant={stateTone(state)}
      className='w-fit capitalize'
    >
      {stateLabel(state)}
    </Badge>
  )
}

const containerName = (container: PlatformContainer) => container.names[0] ?? container.shortId

/**
 * Leave out what the view already says on every row: `showManaged` is off while the list is scoped to
 * Rebroid-managed containers, and `showState` while the list is filtered by state. `showHost` is on while it covers
 * more than one host.
 */
export const createContainerColumns = (
  t: PlatformTranslator,
  {
    showManaged = true,
    showState = true,
    showHost = false
  }: { showManaged?: boolean; showState?: boolean; showHost?: boolean } = {}
): DataGridColumnDef<OnDockerHost<PlatformContainer>>[] => [
  {
    id: 'name',
    accessorFn: container => containerName(container),
    header: t('containers.columns.container'),
    size: 360,
    meta: { label: t('containers.columns.container'), mobile: 'title', skeleton: { kind: 'stacked' } },
    cell: ({ row }) => (
      <ContainerNameCell
        container={row.original}
        showManaged={showManaged}
      />
    )
  },
  ...(showHost ? [createDockerHostColumn<PlatformContainer>(t)] : []),
  ...(showState
    ? [
        {
          id: 'state',
          accessorFn: container => container.state,
          header: t('containers.columns.state'),
          size: 128,
          meta: { label: t('containers.columns.state'), mobile: 'trailing', skeleton: { kind: 'badge' } },
          cell: ({ row }) => <ContainerStateStatus state={row.original.state} />
        } satisfies DataGridColumnDef<OnDockerHost<PlatformContainer>>
      ]
    : []),
  {
    id: 'image',
    accessorFn: container => container.image,
    header: t('containers.columns.image'),
    size: 288,
    meta: { label: t('containers.columns.image'), mobile: 'subtitle', skeleton: { kind: 'text', width: 'w-[84%]' } },
    cell: ({ row }) => (
      <ResourceLink
        href={imageHref({ hostId: row.original.hostId, id: row.original.imageId })}
        className='whitespace-normal break-words text-sm'
      >
        {row.original.image}
      </ResourceLink>
    )
  },
  {
    id: 'applicationId',
    accessorFn: container => container.applicationName ?? container.applicationId ?? '',
    header: t('containers.columns.application'),
    size: 208,
    meta: {
      label: t('containers.columns.application'),
      mobile: 'hidden',
      skeleton: { kind: 'stacked', primaryWidth: 'w-[68%]' }
    },
    cell: ({ row }) =>
      row.original.applicationId ? (
        <ApplicationReference
          id={row.original.applicationId}
          name={row.original.applicationName}
          href={resourceMachineHref(row.original.labels, row.original.applicationId)}
        />
      ) : (
        <span className='text-sm text-foreground-muted'>{t('containers.unmanaged')}</span>
      )
  },
  {
    id: 'networks',
    header: t('containers.columns.networks'),
    size: 288,
    enableSorting: false,
    meta: { label: t('containers.columns.networks'), mobile: 'hidden', skeleton: { kind: 'text', width: 'w-[74%]' } },
    cell: ({ row }) => (
      <div className='flex flex-wrap gap-1 text-sm text-foreground-muted'>
        {row.original.networks.length > 0
          ? row.original.networks.map(network => (
              <ResourceLink
                key={network}
                href={networkHref({ hostId: row.original.hostId, id: network })}
                className='max-w-full whitespace-normal break-words'
              >
                {network}
              </ResourceLink>
            ))
          : t('inventory.none')}
      </div>
    )
  }
]

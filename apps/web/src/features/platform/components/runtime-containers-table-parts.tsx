'use client'

import { useSyncExternalStore } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Visible } from '@/components/ui/visible'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { containerResourceHref, networkHref } from '@/shared/model/container-resource-href'
import { publishedPortHref, publishedPorts } from '@/shared/model/platform/container-ports'
import { containerProject, readContainerStatus } from '@/shared/model/platform/container-status'
import { dockerRowId, isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { DataGridEmpty, DataGridId, DataGridStatus, DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ImageReference } from '@/shared/ui/runtime-image/image-reference'
import { ContainerIcon } from './container-icon'
import { ContainerUpdateStatus } from './container-update-status'
import { createDockerHostColumn } from './docker-host-column'
import { ResourceFlagPill } from './resource-flag-pill'
import { buildContainersGridHref } from './runtime-containers-section-model'
import { imageHref } from './runtime-images-section-model'
import type { PlatformTranslator } from './platform-translator'
import type { ContainerUpdatePhase } from '../hooks/use-container-updates'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const stateTone = (state: string): BadgeTone => {
  if (state === 'running') return 'success'
  if (state === 'exited' || state === 'dead') return 'danger'
  if (state === 'paused' || state === 'restarting') return 'warning'
  return 'neutral'
}

const healthText = { healthy: 'text-success', unhealthy: 'text-danger', starting: 'text-warning' } as const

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

  // The narrow list leaves the ID to the page of the resource.
  const flagged = (showManaged && container.managed) || container.orphaned
  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)}>
      <ContainerIcon
        name={name}
        image={container.image}
      />
      <div className='flex min-w-0 flex-col gap-1.5'>
        <ResourceLink
          href={containerResourceHref(container)}
          className='self-start truncate font-medium'
        >
          {name}
        </ResourceLink>
        <div className={cn('flex min-w-0 items-center gap-2', !flagged && styles.settingsWideOnly)}>
          <span className={styles.settingsWideOnly}>
            <DataGridId
              value={container.id}
              display={container.shortId}
              label={t('containers.copyId')}
            />
          </span>
          <Visible when={showManaged && container.managed}>
            <ResourceFlagPill tone='primary'>{t('inventory.flags.managed')}</ResourceFlagPill>
          </Visible>
          <Visible when={container.orphaned}>
            <ResourceFlagPill tone='danger'>{t('inventory.flags.orphaned')}</ResourceFlagPill>
          </Visible>
        </div>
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

/** The state, and under it since when and how the container's own health check sees it. */
const ContainerStatusCell = ({ container }: { container: PlatformContainer }) => {
  const t = useTranslations('platform.containers')
  const stateLabel = useContainerStateLabel()
  const formatters = useFormatters()
  const { health, seconds, exitCode } = readContainerStatus(container.status)
  const time = seconds === null ? null : formatters.uptime(seconds * 1000)
  const finished = container.state === 'exited' && exitCode === 0
  let detail = time
  if (time && exitCode !== null) detail = t('exitedAgo', { code: exitCode, time })
  return (
    <div className='grid min-w-0 gap-1'>
      <DataGridStatus
        tone={finished ? 'neutral' : stateTone(container.state)}
        pulse={container.state === 'restarting'}
        className='capitalize'
      >
        {stateLabel(container.state)}
      </DataGridStatus>
      {detail || health ? (
        <span className='flex min-w-0 gap-1.5 truncate text-xs text-foreground-muted'>
          {detail ? <span className='truncate tabular-nums'>{detail}</span> : null}
          {health ? <span className={healthText[health]}>{t(`health.${health}`)}</span> : null}
        </span>
      ) : null}
    </div>
  )
}

const ContainerCpuCell = ({ usage }: Pick<PlatformContainer, 'usage'>) => {
  const intl = useFormatter()
  if (!usage || usage.cpuPercent === null) return <DataGridEmpty />
  return (
    <span className='text-sm tabular-nums'>
      {intl.number(usage.cpuPercent / 100, { style: 'percent', maximumFractionDigits: 1 })}
    </span>
  )
}

const ContainerMemoryCell = ({ usage }: Pick<PlatformContainer, 'usage'>) => {
  const formatters = useFormatters()
  if (!usage) return <DataGridEmpty />
  return <span className='text-sm tabular-nums'>{formatters.bytes(usage.memoryBytes, { precision: 'compact' })}</span>
}

const subscribeNever = () => () => undefined
/** The name this browser reached Rebroid at; null while the server renders. */
const useConsoleHostname = () =>
  useSyncExternalStore(
    subscribeNever,
    () => window.location.hostname,
    () => null
  )

/** Published ports. On Rebroid's own host each opens in a new tab, unless only the host itself can reach it. */
const ContainerPortsCell = ({ container }: { container: OnDockerHost<PlatformContainer> }) => {
  const t = useTranslations('platform.containers')
  const hostname = useConsoleHostname()
  const local = isLocalDockerHost(container.hostId)
  return (
    <DataGridTags
      items={publishedPorts(container.ports).map(port => ({
        key: port.key,
        label: port.label,
        node:
          local && hostname && port.tcp && !port.loopback ? (
            <a
              href={publishedPortHref(port, hostname)}
              target='_blank'
              rel='noreferrer'
              aria-label={t('openPort', { port: port.label })}
              className='truncate font-mono text-xs text-link hover:underline'
            >
              {port.label}
            </a>
          ) : (
            <span className='truncate font-mono text-xs text-foreground-muted'>{port.label}</span>
          )
      }))}
    />
  )
}

const containerName = (container: PlatformContainer) => container.names[0] ?? container.shortId

/**
 * Leave out what the view already says on every row: `showManaged` is off while the list is scoped to
 * Rebroid-managed containers. `showHost` is on while it covers more than one host.
 */
export const createContainerColumns = (
  t: PlatformTranslator,
  {
    showManaged = true,
    showHost = false,
    showUpdates = false,
    updatePhases
  }: {
    showManaged?: boolean
    showHost?: boolean
    showUpdates?: boolean
    /** The running updates, by row. */
    updatePhases?: ReadonlyMap<string, ContainerUpdatePhase>
  } = {}
): DataGridColumnDef<OnDockerHost<PlatformContainer>>[] => [
  {
    id: 'name',
    accessorFn: container => containerName(container),
    header: t('containers.columns.container'),
    size: 280,
    meta: { label: t('containers.columns.container'), mobile: 'title', skeleton: { kind: 'stacked', tile: true } },
    cell: ({ row }) => (
      <ContainerNameCell
        container={row.original}
        showManaged={showManaged}
      />
    )
  },
  ...(showHost ? [createDockerHostColumn<PlatformContainer>(t)] : []),
  {
    id: 'state',
    accessorFn: container => container.state,
    header: t('containers.columns.state'),
    size: 160,
    meta: { label: t('containers.columns.state'), mobile: 'trailing', skeleton: { kind: 'stacked' } },
    cell: ({ row }) => <ContainerStatusCell container={row.original} />
  },
  ...(showUpdates
    ? [
        {
          id: 'update',
          accessorFn: container => container.update ?? '',
          header: t('containers.columns.update'),
          size: 176,
          meta: { label: t('containers.columns.update'), mobile: 'hidden', skeleton: { kind: 'text' } },
          cell: ({ row }) => (
            <ContainerUpdateStatus
              update={row.original.update}
              phase={updatePhases?.get(dockerRowId(row.original))}
            />
          )
        } satisfies DataGridColumnDef<OnDockerHost<PlatformContainer>>
      ]
    : []),
  {
    id: 'image',
    accessorFn: container => container.image,
    header: t('containers.columns.image'),
    size: 256,
    meta: { label: t('containers.columns.image'), mobile: 'subtitle', skeleton: { kind: 'text', width: 'w-[84%]' } },
    cell: ({ row }) => (
      <ResourceLink
        href={imageHref({ hostId: row.original.hostId, id: row.original.imageId })}
        className='text-sm'
      >
        <ImageReference reference={row.original.image} />
      </ResourceLink>
    )
  },
  {
    id: 'cpu',
    accessorFn: container => container.usage?.cpuPercent ?? -1,
    header: t('containers.columns.cpu'),
    size: 80,
    meta: { label: t('containers.columns.cpu'), mobile: 'hidden', skeleton: { kind: 'text' } },
    cell: ({ row }) => <ContainerCpuCell usage={row.original.usage} />
  },
  {
    id: 'memory',
    accessorFn: container => container.usage?.memoryBytes ?? -1,
    header: t('containers.columns.memory'),
    size: 104,
    meta: { label: t('containers.columns.memory'), mobile: 'hidden', skeleton: { kind: 'text' } },
    cell: ({ row }) => <ContainerMemoryCell usage={row.original.usage} />
  },
  {
    id: 'project',
    accessorFn: container => containerProject(container) ?? '',
    header: t('containers.columns.project'),
    size: 176,
    meta: { label: t('containers.columns.project'), mobile: 'hidden', skeleton: { kind: 'text' } },
    cell: ({ row }) => {
      const project = containerProject(row.original)
      if (!project) return <DataGridEmpty />
      return (
        <ResourceLink
          href={buildContainersGridHref({ gridQuery: {}, patch: { project } })}
          className='text-sm'
        >
          {project}
        </ResourceLink>
      )
    }
  },
  {
    id: 'ports',
    header: t('containers.columns.ports'),
    size: 176,
    enableSorting: false,
    meta: { label: t('containers.columns.ports'), mobile: 'hidden', skeleton: { kind: 'text' } },
    cell: ({ row }) => <ContainerPortsCell container={row.original} />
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
        <DataGridEmpty />
      )
  },
  {
    id: 'networks',
    header: t('containers.columns.networks'),
    size: 208,
    enableSorting: false,
    meta: { label: t('containers.columns.networks'), mobile: 'hidden', skeleton: { kind: 'text', width: 'w-[74%]' } },
    cell: ({ row }) => (
      <DataGridTags
        max={1}
        items={row.original.networks.map(network => ({
          key: network,
          label: network,
          node: (
            <ResourceLink
              href={networkHref({ hostId: row.original.hostId, id: network })}
              className='truncate text-sm'
            >
              {network}
            </ResourceLink>
          )
        }))}
      />
    )
  }
]

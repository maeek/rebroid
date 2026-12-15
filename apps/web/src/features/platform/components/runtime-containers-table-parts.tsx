'use client'

import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { cn } from '@/lib/utils'
import { DataGridId, DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceFlagPill } from './resource-flag-pill'
import type { PlatformContainer } from '@/shared/contracts/platform'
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
  container: PlatformContainer
  showManaged: boolean
  className?: string
}) => {
  const name = container.names[0] ?? container.shortId

  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <div className='flex min-w-0 items-center gap-2'>
        <Tooltip>
          <TooltipTrigger asChild>
            <ResourceLink
              href={`/runtime/containers/${container.id}`}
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
          label='Copy container ID'
        />
        <Visible when={showManaged && container.managed}>
          <ResourceFlagPill tone='primary'>managed</ResourceFlagPill>
        </Visible>
        <Visible when={container.orphaned}>
          <ResourceFlagPill tone='danger'>orphaned</ResourceFlagPill>
        </Visible>
      </div>
    </div>
  )
}

/** The container state as a dot and a word, for grid cells. */
export const ContainerStateStatus = ({ state }: { state: string }) => (
  <DataGridStatus
    tone={stateTone(state)}
    pulse={state === 'restarting'}
    className='capitalize'
  >
    {state}
  </DataGridStatus>
)

export const ContainerStateBadge = ({ state }: { state: string }) => (
  <Badge
    variant={stateTone(state)}
    className='w-fit capitalize'
  >
    {state}
  </Badge>
)

const containerName = (container: PlatformContainer) => container.names[0] ?? container.shortId

/**
 * Leave out what the view already says on every row: `showManaged` is off while the list is scoped to
 * Rebroid-managed containers, and `showState` while the list is filtered by state.
 */
export const createContainerColumns = ({
  showManaged = true,
  showState = true
}: { showManaged?: boolean; showState?: boolean } = {}): DataGridColumnDef<PlatformContainer>[] => [
  {
    id: 'name',
    accessorFn: container => containerName(container),
    header: 'Container',
    size: 360,
    meta: { label: 'Container', mobile: 'title', skeleton: { kind: 'stacked' } },
    cell: ({ row }) => (
      <ContainerNameCell
        container={row.original}
        showManaged={showManaged}
      />
    )
  },
  ...(showState
    ? [
        {
          id: 'state',
          accessorFn: container => container.state,
          header: 'State',
          size: 128,
          meta: { label: 'State', mobile: 'trailing', skeleton: { kind: 'badge' } },
          cell: ({ row }) => <ContainerStateStatus state={row.original.state} />
        } satisfies DataGridColumnDef<PlatformContainer>
      ]
    : []),
  {
    id: 'image',
    accessorFn: container => container.image,
    header: 'Image',
    size: 288,
    meta: { label: 'Image', mobile: 'subtitle', skeleton: { kind: 'text', width: 'w-[84%]' } },
    cell: ({ row }) => (
      <ResourceLink
        href={`/runtime/images/${encodeURIComponent(row.original.imageId)}`}
        className='whitespace-normal break-words text-sm'
      >
        {row.original.image}
      </ResourceLink>
    )
  },
  {
    id: 'applicationId',
    accessorFn: container => container.applicationName ?? container.applicationId ?? '',
    header: 'Application',
    size: 208,
    meta: { label: 'Application', mobile: 'hidden', skeleton: { kind: 'stacked', primaryWidth: 'w-[68%]' } },
    cell: ({ row }) =>
      row.original.applicationId ? (
        <ApplicationReference
          id={row.original.applicationId}
          name={row.original.applicationName}
        />
      ) : (
        <span className='text-sm text-foreground-muted'>Unmanaged</span>
      )
  },
  {
    id: 'networks',
    header: 'Networks',
    size: 288,
    enableSorting: false,
    meta: { label: 'Networks', mobile: 'hidden', skeleton: { kind: 'text', width: 'w-[74%]' } },
    cell: ({ row }) => (
      <div className='flex flex-wrap gap-1 text-sm text-foreground-muted'>
        {row.original.networks.length > 0
          ? row.original.networks.map(network => (
              <ResourceLink
                key={network}
                href={`/runtime/networks/${encodeURIComponent(network)}`}
                className='max-w-full whitespace-normal break-words'
              >
                {network}
              </ResourceLink>
            ))
          : 'none'}
      </div>
    )
  }
]

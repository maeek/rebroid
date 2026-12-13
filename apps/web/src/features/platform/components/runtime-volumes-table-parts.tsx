import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { ApplicationReference } from '@/shared/ui/application-reference'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { volumeSizeSummary } from './runtime-volumes-section-model'
import type { PlatformVolume } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const VolumeNameCell = ({ volume, showManaged }: { volume: PlatformVolume; showManaged: boolean }) => (
  <div className='flex min-w-0 flex-col gap-1.5'>
    <Tooltip>
      <TooltipTrigger asChild>
        <span className='block min-w-0 whitespace-normal break-words font-medium'>{volume.name}</span>
      </TooltipTrigger>
      <TooltipContent className='max-w-sm break-all'>{volume.name}</TooltipContent>
    </Tooltip>
    <Visible when={showManaged && volume.managed}>
      <div className='flex flex-wrap items-center gap-2'>
        <span className='shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary'>managed</span>
      </div>
    </Visible>
  </div>
)

const VolumeDeviceCell = ({ volume }: { volume: PlatformVolume }) => {
  if (!volume.applicationId) return <span className='text-sm text-foreground-muted'>Untracked</span>
  const profile = volume.profile ? `Profile ${volume.profile}` : 'Default profile'
  if (volume.orphaned) {
    return (
      <div className='grid min-w-0 gap-1'>
        <span className='w-fit rounded-full bg-danger/15 px-2 py-0.5 text-xs text-danger'>device removed</span>
        <span
          className='truncate font-mono text-xs text-foreground-muted'
          title={volume.applicationId}
        >
          {volume.applicationId}
        </span>
      </div>
    )
  }
  return (
    <div className='grid min-w-0 gap-1'>
      <ApplicationReference
        id={volume.applicationId}
        name={volume.applicationName}
      />
      <span className='truncate text-xs text-foreground-muted'>{profile}</span>
    </div>
  )
}

const unsizedLabels: Partial<Record<ReturnType<typeof volumeSizeSummary>['status'], string>> = {
  pending: 'Measuring…',
  unavailable: 'Unavailable'
}

const VolumeSizeCell = ({ volume }: { volume: PlatformVolume }) => {
  const { value, status, measuredAt } = volumeSizeSummary(volume.size)
  if (value === null) {
    return <span className='text-sm text-foreground-muted'>{unsizedLabels[status] ?? 'Not measured'}</span>
  }
  return (
    <div className='grid min-w-0 gap-0.5'>
      <span className='text-sm tabular-nums text-foreground'>{value}</span>
      <span className='flex min-w-0 items-center gap-1 text-xs text-foreground-muted'>
        {status === 'updating' ? 'Updating ·' : null}
        {status === 'stale' ? 'Stale ·' : null}
        {status === 'unavailable' ? 'Not updated ·' : null}
        <DataGridTime
          value={measuredAt}
          className='text-xs'
        />
      </span>
    </div>
  )
}

/** `showManaged` is off while the list is already scoped to Rebroid-managed volumes. */
export const createVolumeColumns = ({
  showManaged = true
}: { showManaged?: boolean } = {}): DataGridColumnDef<PlatformVolume>[] => [
  {
    id: 'name',
    accessorFn: volume => volume.name,
    header: 'Volume',
    size: 320,
    meta: { label: 'Volume', mobile: 'title', skeleton: { kind: 'stacked' } },
    cell: ({ row }) => (
      <VolumeNameCell
        volume={row.original}
        showManaged={showManaged}
      />
    )
  },
  {
    id: 'applicationId',
    accessorFn: volume => volume.applicationName ?? volume.applicationId ?? '',
    header: 'Device',
    size: 224,
    meta: { label: 'Device', mobile: 'subtitle', skeleton: { kind: 'stacked', primaryWidth: 'w-[68%]' } },
    cell: ({ row }) => <VolumeDeviceCell volume={row.original} />
  },
  {
    id: 'sizeBytes',
    accessorFn: volume => volume.size.bytes ?? -1,
    header: 'Size',
    size: 160,
    meta: { label: 'Size', mobile: 'trailing', skeleton: { kind: 'stacked', primaryWidth: 'w-16' } },
    cell: ({ row }) => <VolumeSizeCell volume={row.original} />
  },
  {
    id: 'containers',
    accessorFn: volume => volume.containers.length,
    header: 'Mounted by',
    size: 240,
    meta: { label: 'Mounted by', mobile: 'hidden', skeleton: { kind: 'text', width: 'w-[70%]' } },
    cell: ({ row }) => (
      <div className='flex flex-wrap gap-1 text-sm text-foreground-muted'>
        {row.original.containers.length > 0
          ? row.original.containers.map(container => (
              <ResourceLink
                key={container.id}
                href={`/runtime/containers/${encodeURIComponent(container.id)}`}
                className='max-w-full whitespace-normal break-words'
              >
                {container.name}
              </ResourceLink>
            ))
          : 'none'}
      </div>
    )
  },
  {
    id: 'driver',
    accessorFn: volume => volume.driver,
    header: 'Driver',
    size: 112,
    meta: { label: 'Driver', mobile: 'hidden', skeleton: { kind: 'text', width: 'w-14' } },
    cell: ({ row }) => <span className='text-sm text-foreground-muted'>{row.original.driver}</span>
  },
  {
    id: 'createdAt',
    accessorFn: volume => volume.createdAt ?? '',
    header: 'Created',
    size: 144,
    meta: { label: 'Created', mobile: 'hidden', skeleton: { kind: 'text', width: 'w-24' } },
    cell: ({ row }) => <DataGridTime value={row.original.createdAt} />
  }
]

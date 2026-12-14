import type { ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { cn } from '@/lib/utils'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceFlagPill } from './resource-flag-pill'
import { volumeHref, volumeSizeSummary } from './runtime-volumes-section-model'
import type { PlatformVolume } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const VolumeNameCell = ({ volume, showManaged }: { volume: PlatformVolume; showManaged: boolean }) => (
  <div className='flex min-w-0 flex-col gap-1.5'>
    <Tooltip>
      <TooltipTrigger asChild>
        <ResourceLink
          href={volumeHref(volume.name)}
          className='block min-w-0 whitespace-normal break-words font-medium'
        >
          {volume.name}
        </ResourceLink>
      </TooltipTrigger>
      <TooltipContent className='max-w-sm break-all'>{volume.name}</TooltipContent>
    </Tooltip>
    <Visible when={showManaged && volume.managed}>
      <div className='flex flex-wrap items-center gap-2'>
        <ResourceFlagPill tone='primary'>managed</ResourceFlagPill>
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
        <Tooltip>
          <TooltipTrigger asChild>
            <ResourceFlagPill
              tone='warning'
              className='w-fit'
            >
              Removed device
            </ResourceFlagPill>
          </TooltipTrigger>
          <TooltipContent className='max-w-sm break-all'>
            Data kept from device {volume.applicationId} after it was removed.
          </TooltipContent>
        </Tooltip>
        <span className='truncate text-xs text-foreground-muted'>{profile} · data kept</span>
      </div>
    )
  }
  // The volume name already carries the device ID, so the row shows the device by name only.
  return (
    <div className='grid min-w-0 gap-1'>
      <ResourceLink
        href={`/devices/${encodeURIComponent(volume.applicationId)}`}
        title={volume.applicationId}
        className='whitespace-normal break-words font-medium'
      >
        {volume.applicationName || 'Open device'}
      </ResourceLink>
      <span className='truncate text-xs text-foreground-muted'>{profile}</span>
    </div>
  )
}

type VolumeSizeStatus = ReturnType<typeof volumeSizeSummary>['status']

const notMeasuredHint =
  'Rebroid measures sizes only when you ask, because it reads every file. Choose Measure sizes, or schedule Measure Docker volume sizes in Maintenance tasks.'

/** What each size state means, shown on hover, and the label for a size that has no value yet. */
const sizeStates: Record<VolumeSizeStatus, { prefix?: string; unsized: string; hint: string | null }> = {
  current: { prefix: 'Measured', unsized: 'Not measured', hint: null },
  updating: { prefix: 'Updating ·', unsized: 'Measuring…', hint: 'Rebroid is measuring this volume again.' },
  pending: { unsized: 'Measuring…', hint: 'Rebroid is measuring this volume.' },
  failed: { unsized: "Couldn't measure", hint: null },
  unavailable: {
    unsized: 'Unavailable',
    hint: 'Rebroid cannot measure sizes without its helper image. See the notice above.'
  },
  unmeasured: { unsized: 'Not measured', hint: notMeasuredHint }
}

const SizeHint = ({ hint, children }: { hint: string | null; children: ReactNode }) =>
  hint ? (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className='max-w-xs break-words'>{hint}</TooltipContent>
    </Tooltip>
  ) : (
    children
  )

const VolumeSizeCell = ({ volume }: { volume: PlatformVolume }) => {
  const { value, status, measuredAt, failureReason } = volumeSizeSummary(volume.size)
  const { prefix, unsized, hint } = sizeStates[status]
  const failed = status === 'failed'
  const shownHint = failed
    ? `${failureReason ?? 'The size helper could not read this volume.'} Open the volume for details.`
    : hint
  if (value === null) {
    return (
      <SizeHint hint={shownHint}>
        <span className={cn('text-sm', failed ? 'text-warning' : 'text-foreground-muted')}>{unsized}</span>
      </SizeHint>
    )
  }
  return (
    <div className='grid min-w-0 gap-0.5'>
      <span className='text-sm tabular-nums text-foreground'>{value}</span>
      <SizeHint hint={shownHint}>
        {failed ? (
          <span className='text-xs text-warning'>Couldn&apos;t measure again</span>
        ) : (
          <span className='flex min-w-0 items-center gap-1 text-xs text-foreground-muted'>
            {prefix ?? null}
            <DataGridTime
              value={measuredAt}
              className='text-xs'
            />
          </span>
        )}
      </SizeHint>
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

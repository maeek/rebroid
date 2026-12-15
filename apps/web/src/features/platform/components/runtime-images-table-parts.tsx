import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatBytes } from '@/lib/format-bytes'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { imageUsage, imageUsageSummary } from '@/shared/model/runtime-image/image-usage'
import { DataGridId, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { RuntimeImageBadges } from './runtime-image-badges'
import { formatImageContainerCount, getImageSecondaryLabel, imageDeviceHref } from './runtime-images-section-model'
import type { PlatformInventoryImage } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const ImageNameCell = ({ image }: { image: PlatformInventoryImage }) => {
  const name = imageDisplayName(image)
  const secondary = getImageSecondaryLabel(image)

  return (
    <div className='flex min-w-0 flex-col gap-1'>
      <Tooltip>
        <TooltipTrigger asChild>
          <ResourceLink
            href={`/runtime/images/${encodeURIComponent(image.id)}`}
            className='block min-w-0 whitespace-normal break-words font-medium'
          >
            {name}
          </ResourceLink>
        </TooltipTrigger>
        <TooltipContent className='max-w-sm break-all'>{name}</TooltipContent>
      </Tooltip>
      <div className='truncate text-xs text-foreground-muted'>{secondary || image.shortId}</div>
      <RuntimeImageBadges
        image={image}
        max={2}
      />
    </div>
  )
}

// A row names the first few devices and counts the rest; the details page lists them all.
const visibleDevices = 2

/** The devices configured to run the image, then its containers. A removed container does not make it unused. */
const ImageUsageCell = ({ image }: { image: PlatformInventoryImage }) => {
  const usage = imageUsage(image)
  if (usage === 'unused') return <span className='text-sm text-foreground-muted'>Not in use</span>
  const shown = image.applications.slice(0, visibleDevices)
  const hidden = image.applications.length - shown.length
  return (
    <div className='grid min-w-0 gap-0.5 text-sm'>
      {shown.length ? (
        <div className='flex min-w-0 flex-wrap gap-x-2'>
          {shown.map(application => (
            <ResourceLink
              key={application.id}
              href={imageDeviceHref(application.id)}
              title={application.id}
              className='max-w-full truncate font-medium'
            >
              {application.name}
            </ResourceLink>
          ))}
          {hidden > 0 ? <span className='text-foreground-muted'>+{hidden}</span> : null}
        </div>
      ) : null}
      <span className='text-xs text-foreground-muted'>
        {image.containers === 0 ? 'No containers' : `Containers: ${formatImageContainerCount(image.containers)}`}
      </span>
    </div>
  )
}

export const createImageColumns = (): DataGridColumnDef<PlatformInventoryImage>[] => [
  {
    id: 'name',
    accessorFn: image => imageDisplayName(image),
    header: 'Image',
    size: 384,
    meta: {
      label: 'Image',
      mobile: 'title',
      skeleton: {
        kind: 'custom',
        render: () => (
          <div className='grid gap-1'>
            <Skeleton className='h-5 w-[78%]' />
            <Skeleton className='h-4 w-[42%] opacity-70' />
            <div className='flex h-5 gap-1'>
              <Skeleton className='h-5 w-16 rounded-full' />
              <Skeleton className='h-5 w-20 rounded-full' />
            </div>
          </div>
        )
      }
    },
    cell: ({ row }) => <ImageNameCell image={row.original} />
  },
  {
    id: 'sizeBytes',
    accessorFn: image => image.sizeBytes,
    header: 'Size',
    size: 144,
    meta: { label: 'Size', mobile: 'trailing', kind: 'bytes', skeleton: { kind: 'text', width: 'w-20' } },
    cell: ({ row }) => <span className='text-sm text-foreground-muted'>{formatBytes(row.original.sizeBytes)}</span>
  },
  {
    id: 'createdAt',
    accessorFn: image => image.createdAt,
    header: 'Created',
    size: 144,
    meta: { label: 'Created', mobile: 'subtitle', showCompactLabel: true, skeleton: { kind: 'text', width: 'w-24' } },
    cell: ({ row }) => <DataGridTime value={row.original.createdAt} />
  },
  {
    id: 'containers',
    accessorFn: image => imageUsageSummary(image),
    header: 'Used by',
    size: 208,
    meta: {
      label: 'Used by',
      mobile: 'subtitle',
      showCompactLabel: true,
      skeleton: { kind: 'stacked', primaryWidth: 'w-[60%]' }
    },
    cell: ({ row }) => <ImageUsageCell image={row.original} />
  },
  {
    id: 'id',
    header: 'ID',
    size: 168,
    enableSorting: false,
    meta: { label: 'ID', mobile: 'hidden', kind: 'id', skeleton: { kind: 'text', width: 'w-28' } },
    cell: ({ row }) => (
      <DataGridId
        value={row.original.id}
        display={row.original.shortId}
        label='Copy image ID'
      />
    )
  }
]

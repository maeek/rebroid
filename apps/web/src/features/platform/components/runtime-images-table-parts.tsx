import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatBytes } from '@/lib/format-bytes'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { DataGridId, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { RuntimeImageBadges } from './runtime-image-badges'
import { formatImageContainerCount, getImageSecondaryLabel } from './runtime-images-section-model'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const ImageNameCell = ({ image }: { image: PlatformImage }) => {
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

export const createImageColumns = (): DataGridColumnDef<PlatformImage>[] => [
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
    accessorFn: image => image.containers,
    header: 'Containers',
    size: 128,
    meta: {
      label: 'Containers',
      mobile: 'subtitle',
      showCompactLabel: true,
      kind: 'number',
      skeleton: { kind: 'text', width: 'w-12' }
    },
    cell: ({ row }) => (
      <span className='text-sm text-foreground-muted'>{formatImageContainerCount(row.original.containers)}</span>
    )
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

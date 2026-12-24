import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useFormatters } from '@/lib/use-formatters'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { imageUsage, imageUsageSummary, type ImageUsageTranslator } from '@/shared/model/runtime-image/image-usage'
import { DataGridId, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { createDockerHostColumn } from './docker-host-column'
import { RuntimeImageBadges } from './runtime-image-badges'
import { getImageSecondaryLabel, imageDeviceHref, imageHref } from './runtime-images-section-model'
import type { PlatformTranslator } from './platform-translator'
import type { OnDockerHost, PlatformInventoryImage } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const ImageNameCell = ({ image }: { image: OnDockerHost<PlatformInventoryImage> }) => {
  const name = imageDisplayName(image)
  const secondary = getImageSecondaryLabel(image)

  return (
    <div className='flex min-w-0 flex-col gap-1'>
      <Tooltip>
        <TooltipTrigger asChild>
          <ResourceLink
            href={imageHref(image)}
            className='block min-w-0 whitespace-normal break-words font-medium'
          >
            {name}
          </ResourceLink>
        </TooltipTrigger>
        <TooltipContent className='max-w-sm break-all'>{name}</TooltipContent>
      </Tooltip>
      <div className='truncate text-xs text-foreground-muted'>{secondary || image.shortId}</div>
      {/* The badges say what Android an image holds, which matters only where devices run. */}
      {isLocalDockerHost(image.hostId) ? (
        <RuntimeImageBadges
          image={image}
          max={2}
        />
      ) : null}
    </div>
  )
}

// A row names the first few devices and counts the rest; the details page lists them all.
const visibleDevices = 2

/** The devices configured to run the image, then its containers. A removed container does not make it unused. */
const ImageUsageCell = ({ image }: { image: PlatformInventoryImage }) => {
  const t = useTranslations('platform.images')
  const usage = imageUsage(image)
  if (usage === 'unused') return <span className='text-sm text-foreground-muted'>{t('notInUse')}</span>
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
          {hidden > 0 ? <span className='text-foreground-muted'>{`+${hidden}`}</span> : null}
        </div>
      ) : null}
      <span className='text-xs text-foreground-muted'>
        {image.containers < 0 ? t('containerCountUnknown') : t('containerCount', { count: image.containers })}
      </span>
    </div>
  )
}

const ImageSizeCell = ({ bytes }: { bytes: number }) => {
  const format = useFormatters()
  return <span className='text-sm text-foreground-muted'>{format.bytes(bytes)}</span>
}

/** `showHost` is on while the list covers more than one host. */
export const createImageColumns = (
  t: PlatformTranslator,
  tUsage: ImageUsageTranslator,
  { showHost = false }: { showHost?: boolean } = {}
): DataGridColumnDef<OnDockerHost<PlatformInventoryImage>>[] => [
  {
    id: 'name',
    accessorFn: image => imageDisplayName(image),
    header: t('images.columns.image'),
    size: 384,
    meta: {
      label: t('images.columns.image'),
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
  ...(showHost ? [createDockerHostColumn<PlatformInventoryImage>(t)] : []),
  {
    id: 'sizeBytes',
    accessorFn: image => image.sizeBytes,
    header: t('images.columns.size'),
    size: 144,
    meta: {
      label: t('images.columns.size'),
      mobile: 'trailing',
      kind: 'bytes',
      skeleton: { kind: 'text', width: 'w-20' }
    },
    cell: ({ row }) => <ImageSizeCell bytes={row.original.sizeBytes} />
  },
  {
    id: 'createdAt',
    accessorFn: image => image.createdAt,
    header: t('images.columns.created'),
    size: 144,
    meta: {
      label: t('images.columns.created'),
      mobile: 'subtitle',
      showCompactLabel: true,
      skeleton: { kind: 'text', width: 'w-24' }
    },
    cell: ({ row }) => <DataGridTime value={row.original.createdAt} />
  },
  {
    id: 'containers',
    accessorFn: image => imageUsageSummary(image, tUsage),
    header: t('images.columns.usedBy'),
    size: 208,
    meta: {
      label: t('images.columns.usedBy'),
      mobile: 'subtitle',
      showCompactLabel: true,
      skeleton: { kind: 'stacked', primaryWidth: 'w-[60%]' }
    },
    cell: ({ row }) => <ImageUsageCell image={row.original} />
  },
  {
    id: 'id',
    header: t('images.columns.id'),
    size: 168,
    enableSorting: false,
    meta: { label: t('images.columns.id'), mobile: 'hidden', kind: 'id', skeleton: { kind: 'text', width: 'w-28' } },
    cell: ({ row }) => (
      <DataGridId
        value={row.original.id}
        display={row.original.shortId}
        label={t('images.copyId')}
      />
    )
  }
]

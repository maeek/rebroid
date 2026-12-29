import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { imageCreatedAt } from '@/shared/model/runtime-image/image-created-at'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { imageUsage, imageUsageSummary, type ImageUsageTranslator } from '@/shared/model/runtime-image/image-usage'
import { DataGridId, DataGridTags, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceDetail, ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { ImageReference } from '@/shared/ui/runtime-image/image-reference'
import { createDockerHostColumn } from './docker-host-column'
import { ImageUpdateCell } from './image-update-status'
import { buildContainersGridHref } from './runtime-containers-section-model'
import { RuntimeImageBadges } from './runtime-image-badges'
import { imageDeviceHref, imageHref } from './runtime-images-section-model'
import type { PlatformTranslator } from './platform-translator'
import type { OnDockerHost, PlatformInventoryImage } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const ImageNameCell = ({ image }: { image: OnDockerHost<PlatformInventoryImage> }) => {
  const t = useTranslations('platform.images')
  const name = imageDisplayName(image)

  return (
    <ResourceNameCell type='image'>
      <div className='flex min-w-0 flex-col gap-1'>
        <DataGridTags
          max={1}
          items={[name, ...image.repoTags.slice(1)].map(reference => ({
            key: reference,
            label: reference,
            node: (
              <ResourceLink
                href={imageHref(image)}
                className='truncate font-medium'
              >
                <ImageReference reference={reference} />
              </ResourceLink>
            )
          }))}
        />
        <div className='flex min-w-0 items-center gap-2'>
          {name === image.shortId ? (
            <ResourceDetail>{t('unnamed')}</ResourceDetail>
          ) : (
            // The narrow list leaves the ID to the page of the resource.
            <span className={styles.settingsWideOnly}>
              <DataGridId
                value={image.id}
                display={image.shortId}
                label={t('copyId')}
              />
            </span>
          )}
          {/* What Android an image holds matters only where devices run. */}
          {isLocalDockerHost(image.hostId) ? (
            <RuntimeImageBadges
              image={image}
              max={2}
            />
          ) : null}
        </div>
      </div>
    </ResourceNameCell>
  )
}

/** The devices configured to run the image, then its containers. A removed container does not make it unused. */
const ImageUsageCell = ({ image, showHost }: { image: OnDockerHost<PlatformInventoryImage>; showHost: boolean }) => {
  const t = useTranslations('platform.images')
  const usage = imageUsage(image)
  if (usage === 'unused') return <span className='text-sm text-foreground-muted'>{t('notInUse')}</span>
  return (
    <div className='grid min-w-0 gap-0.5 text-sm'>
      {image.applications.length ? (
        <DataGridTags
          max={1}
          items={image.applications.map(application => ({
            key: application.id,
            label: application.name,
            node: (
              <ResourceLink
                href={imageDeviceHref(application.id)}
                className='truncate font-medium'
              >
                {application.name}
              </ResourceLink>
            )
          }))}
        />
      ) : null}
      {image.containers > 0 ? (
        <ResourceLink
          href={buildContainersGridHref({
            gridQuery: {},
            patch: { image: image.id, host: showHost ? image.hostId : undefined }
          })}
          className='justify-self-start truncate text-xs'
        >
          {t('containerCount', { count: image.containers })}
        </ResourceLink>
      ) : (
        <span className='text-xs text-foreground-muted'>
          {image.containers < 0 ? t('containerCountUnknown') : t('containerCount', { count: image.containers })}
        </span>
      )}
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
  ...(showHost ? [createDockerHostColumn<PlatformInventoryImage>(t)] : []),
  {
    id: 'name',
    accessorFn: image => imageDisplayName(image),
    header: t('images.columns.image'),
    size: 384,
    meta: {
      label: t('images.columns.image'),
      mobile: 'title',
      skeleton: { kind: 'stacked', tile: true }
    },
    cell: ({ row }) => <ImageNameCell image={row.original} />
  },
  {
    id: 'status',
    accessorFn: image => image.update ?? '',
    header: t('images.columns.status'),
    size: 224,
    meta: {
      label: t('images.columns.status'),
      mobile: 'subtitle',
      skeleton: { kind: 'text', width: 'w-28' }
    },
    cell: ({ row }) => <ImageUpdateCell image={row.original} />
  },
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
      mobile: 'hidden',
      skeleton: { kind: 'text', width: 'w-24' }
    },
    cell: ({ row }) => (
      <DataGridTime
        value={imageCreatedAt(row.original)}
        emptyLabel={t('images.createdUnknown')}
      />
    )
  },
  {
    id: 'containers',
    accessorFn: image => imageUsageSummary(image, tUsage),
    header: t('images.columns.usedBy'),
    size: 208,
    meta: {
      label: t('images.columns.usedBy'),
      mobile: 'subtitle',
      skeleton: { kind: 'stacked', primaryWidth: 'w-[60%]' }
    },
    cell: ({ row }) => (
      <ImageUsageCell
        image={row.original}
        showHost={showHost}
      />
    )
  }
]

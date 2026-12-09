import { Badge } from '@/components/ui/badge'
import { resolvePlatformImageRuntimeMetadata } from '@/shared/model/runtime-image/runtime-image-metadata'
import { DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import type { PlatformImage } from '@/shared/contracts/platform'

const spoofingLabel = {
  not_applicable: 'Spoofing n/a',
  external_required: 'Spoofing required',
  present_unverified: 'Spoofing unverified',
  verified: 'Spoofing verified'
} as const

const spoofingVariant = {
  not_applicable: 'neutral',
  external_required: 'warning',
  present_unverified: 'warning',
  verified: 'success'
} as const

type ImageTag = { label: string; variant: 'neutral' | 'info' | 'success' | 'warning' }

const imageTags = (image: PlatformImage): ImageTag[] => {
  const { metadata } = resolvePlatformImageRuntimeMetadata(image)
  const isRedroid = metadata.runtimeKind === 'redroid'
  const tags: (ImageTag | null)[] = [
    { label: isRedroid ? 'Redroid' : 'Generic', variant: isRedroid ? 'info' : 'neutral' },
    metadata.androidVersion ? { label: `Android ${metadata.androidVersion}`, variant: 'neutral' } : null,
    metadata.architecture ? { label: metadata.architecture, variant: 'neutral' } : null,
    metadata.gmsMode === 'microg' ? { label: 'microG', variant: 'success' } : null,
    metadata.gmsMode === 'gapps' ? { label: 'Google Play', variant: 'success' } : null,
    { label: spoofingLabel[metadata.signatureSpoofing], variant: spoofingVariant[metadata.signatureSpoofing] }
  ]
  return tags.filter(tag => tag !== null)
}

/** Every tag on the detail page; in a grid row, `max` keeps the first few and folds the rest into "+n". */
export const RuntimeImageBadges = ({ image, max }: { image: PlatformImage; max?: number }) => {
  const tags = imageTags(image)
  const chip = (tag: ImageTag) => <Badge variant={tag.variant}>{tag.label}</Badge>

  if (max !== undefined)
    return (
      <DataGridTags
        max={max}
        items={tags.map(tag => ({ key: tag.label, label: tag.label, node: chip(tag) }))}
      />
    )

  return (
    <div className='flex flex-wrap items-center gap-1.5'>
      {tags.map(tag => (
        <Badge
          key={tag.label}
          variant={tag.variant}
        >
          {tag.label}
        </Badge>
      ))}
    </div>
  )
}

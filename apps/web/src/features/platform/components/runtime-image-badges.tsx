import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { resolvePlatformImageRuntimeMetadata } from '@/shared/model/runtime-image/runtime-image-metadata'
import { DataGridTag, DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import type { PlatformTranslator } from './platform-translator'
import type { PlatformImage } from '@/shared/contracts/platform'

const spoofingVariant = {
  not_applicable: 'neutral',
  external_required: 'warning',
  present_unverified: 'warning',
  verified: 'success'
} as const

type ImageTag = { label: string; variant: 'neutral' | 'info' | 'success' | 'warning' }

const imageTags = (t: PlatformTranslator, image: PlatformImage): ImageTag[] => {
  const { metadata } = resolvePlatformImageRuntimeMetadata(image)
  const isRedroid = metadata.runtimeKind === 'redroid'
  const tags: (ImageTag | null)[] = [
    { label: isRedroid ? 'Redroid' : t('images.badges.generic'), variant: isRedroid ? 'info' : 'neutral' },
    metadata.androidVersion
      ? { label: t('images.badges.android', { version: metadata.androidVersion }), variant: 'neutral' }
      : null,
    metadata.architecture ? { label: metadata.architecture, variant: 'neutral' } : null,
    metadata.gmsMode === 'microg' ? { label: 'microG', variant: 'success' } : null,
    metadata.gmsMode === 'gapps' ? { label: 'Google Play', variant: 'success' } : null,
    {
      label: t(`images.badges.spoofing.${metadata.signatureSpoofing}`),
      variant: spoofingVariant[metadata.signatureSpoofing]
    }
  ]
  return tags.filter(tag => tag !== null)
}

/** Every tag on the detail page; in a grid row, `max` keeps the first few and folds the rest into "+n". */
export const RuntimeImageBadges = ({ image, max }: { image: PlatformImage; max?: number }) => {
  const t = useTranslations('platform')
  const tags = imageTags(t, image)

  if (max !== undefined)
    return (
      <DataGridTags
        max={max}
        items={tags.map(tag => ({
          key: tag.label,
          label: tag.label,
          node: <DataGridTag variant={tag.variant}>{tag.label}</DataGridTag>
        }))}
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

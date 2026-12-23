import { defaultImageReferenceSchema } from '@rebroid/core/contracts/settings-forms'
import { useTranslations } from 'next-intl'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import {
  findPlatformImageByReference,
  resolvePlatformImageRuntimeMetadata
} from '@/shared/model/runtime-image/runtime-image-metadata'
import type { PlatformImage } from '@/shared/contracts/platform'

type RuntimeImagePickerProps = {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  allowCustomReference?: boolean
  images: PlatformImage[]
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  placeholder?: string
}

type RuntimeImageTranslator = ReturnType<typeof useTranslations<'sharedUi.runtimeImage'>>

const runtimeImageSummary = (t: RuntimeImageTranslator, image: PlatformImage) => {
  const { metadata } = resolvePlatformImageRuntimeMetadata(image)
  const parts: string[] = []
  if (metadata.androidVersion) parts.push(t('android', { version: metadata.androidVersion }))
  if (metadata.architecture) parts.push(metadata.architecture)
  if (metadata.gmsMode === 'gapps') parts.push('Google Play')
  if (metadata.gmsMode === 'microg') parts.push('microG')
  if (metadata.gmsMode === 'none') {
    parts.push(metadata.runtimeKind === 'redroid' ? t('noGoogleServices') : t('customRuntime'))
  }
  return parts.join(' · ')
}

const isRuntimeImageCandidate = (image: PlatformImage) => {
  const { metadata } = resolvePlatformImageRuntimeMetadata(image)
  return metadata.runtimeKind === 'redroid' || image.runtimeMetadataSource === 'stored'
}

const imageReferenceOption = (t: RuntimeImageTranslator) => (query: string) => {
  const reference = defaultImageReferenceSchema.safeParse(query)
  return reference.success ? { value: reference.data, label: reference.data, description: t('useReference') } : null
}

export const RuntimeImagePicker = ({
  allowCustomReference = false,
  images,
  value,
  onChange,
  disabled = false,
  placeholder,
  ...attributes
}: RuntimeImagePickerProps) => {
  const t = useTranslations('sharedUi.runtimeImage')
  const selectedImage = findPlatformImageByReference(images, value)
  const options = images
    .filter(image => isRuntimeImageCandidate(image) || image.id === selectedImage?.id)
    .map(image => ({
      value: imageDisplayName(image),
      label: imageDisplayName(image),
      description: runtimeImageSummary(t, image),
      keywords: [image.id, image.shortId, ...image.repoTags, ...image.repoDigests]
    }))
  const selectedValue = selectedImage ? imageDisplayName(selectedImage) : value
  if (selectedValue && !options.some(option => option.value === selectedValue))
    options.unshift({
      value: selectedValue,
      label: selectedValue,
      description: t('metadataUnavailable'),
      keywords: []
    })
  return (
    <SingleSelectCombobox
      {...attributes}
      options={options}
      createOption={allowCustomReference ? imageReferenceOption(t) : undefined}
      value={selectedValue}
      onValueChange={onChange}
      disabled={disabled}
      placeholder={placeholder ?? t('placeholder')}
    />
  )
}

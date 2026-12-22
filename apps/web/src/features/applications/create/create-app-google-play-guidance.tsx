import type { ReactNode } from 'react'
import { IconCheck, IconHelpCircle } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { recommendGooglePlayImage } from './google-play-image-recommendation'
import type { UploadedApk } from '@/shared/contracts/application'
import type { PlatformImage } from '@/shared/contracts/platform'

const verdictIcons: Partial<Record<UploadedApk['googlePlayServices']['verdict'], ReactNode>> = {
  not_detected: <IconCheck className='size-5' />,
  unknown: <IconHelpCircle className='size-5' />
}

export const CreateAppGooglePlayGuidance = ({
  uploadedApk,
  images,
  selectedImage,
  imageIncludesGooglePlay,
  canChangeImage,
  canBuildImages,
  onUseImage
}: {
  uploadedApk: UploadedApk
  images: PlatformImage[]
  selectedImage: string
  imageIncludesGooglePlay: boolean | null
  canChangeImage: boolean
  canBuildImages: boolean
  onUseImage: (image: string) => void
}) => {
  const t = useTranslations('applications.create.googlePlay')
  const analysis = uploadedApk.googlePlayServices
  const needsGapps = analysis.verdict === 'required' || analysis.verdict === 'likely'

  if (needsGapps && imageIncludesGooglePlay) {
    return (
      <Notice
        tone='success'
        title={t('includedTitle')}
        description={t('includedDescription')}
      />
    )
  }

  const recommendation = needsGapps ? recommendGooglePlayImage(images, selectedImage) : null
  let action: ReactNode = null

  if (recommendation && canChangeImage) {
    action = (
      <Button
        size='sm'
        type='button'
        onClick={() => onUseImage(imageDisplayName(recommendation))}
      >
        {t('useRecommended')}
      </Button>
    )
  } else if (needsGapps && !recommendation && canBuildImages) {
    action = (
      <Button
        size='sm'
        type='button'
        asChild
      >
        <Link href={withQuery(pagePath('/admin/docker/images/build'), { apk: uploadedApk.id })}>{t('buildImage')}</Link>
      </Button>
    )
  }

  let description = t(`verdict.${analysis.verdict}.description`)
  if (needsGapps) {
    const lacks = imageIncludesGooglePlay === false
    const sentences = [description, lacks ? t('imageLacks') : t('imageUnconfirmed')]
    if (!action) sentences.push(lacks ? t('askForImage') : t('askToCheck'))
    description = sentences.join(' ')
  }
  return (
    <Notice
      tone={needsGapps ? 'warning' : 'info'}
      title={t(`verdict.${analysis.verdict}.title`)}
      description={description}
      icon={verdictIcons[analysis.verdict]}
      actions={action}
    />
  )
}

'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'

export type RegistryView = 'library' | 'review'

/** Switches between the registry's sections. Shown only to people who can open more than one. */
export const RegistryViews = ({ value }: { value: RegistryView }) => {
  const t = useTranslations('applications.apks.registry')
  const router = useRouter()
  return (
    <SegmentedControl
      size='sm'
      aria-label={t('views.label')}
      value={value}
      options={[
        { value: 'library', label: t('views.library') },
        { value: 'review', label: t('views.review') }
      ]}
      onValueChange={next => router.push(next === 'review' ? '/registry?view=review' : '/registry')}
    />
  )
}

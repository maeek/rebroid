'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'

export type RegistryView = 'library' | 'review' | 'templates'

const hrefOf = (view: RegistryView) => (view === 'library' ? '/registry' : `/registry?view=${view}`)

/** Switches between the registry's sections. Shown only to people who can open more than one. */
export const RegistryViews = ({ value, views }: { value: RegistryView; views: readonly RegistryView[] }) => {
  const t = useTranslations('applications.apks.registry')
  const router = useRouter()
  return (
    <SegmentedControl
      size='sm'
      aria-label={t('views.label')}
      value={value}
      options={views.map(view => ({ value: view, label: t(`views.${view}`) }))}
      onValueChange={next => router.push(hrefOf(next))}
    />
  )
}

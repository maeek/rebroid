'use client'

import { useTranslations } from 'next-intl'
import { PageBreadcrumbs } from '@/shared/ui/page/page-breadcrumbs'

export const AppResourceBreadcrumbs = ({ appName }: { appName?: string }) => {
  const t = useTranslations('applications.detail.breadcrumbs')
  return (
    <PageBreadcrumbs items={[{ label: t('devices'), href: '/machines' }, { label: appName ?? t('appFallback') }]} />
  )
}

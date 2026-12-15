import type { ComponentProps, ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import type { DisplayServiceHealth } from '@/shared/model/diagnostics/service-health'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ServiceHealthNotice } from './service-health-notice'
import { useServiceHealthState } from './use-service-health-state'

export const ServiceDetailLayout = ({
  title,
  refresh,
  actions,
  children,
  health,
  healthNotice,
  loading = false,
  gridToolbar = false,
  navigation
}: {
  title: string
  refresh: ReactNode
  actions?: ReactNode
  children: ReactNode
  health?: DisplayServiceHealth
  healthNotice?: Omit<ComponentProps<typeof ServiceHealthNotice>, 'health'>
  loading?: boolean
  gridToolbar?: boolean
  navigation?: Pick<ComponentProps<typeof PageHeader>, 'section' | 'trail' | 'breadcrumbLabel'>
}) => {
  const t = useTranslations('sharedUi.serviceDetail')
  const healthState = useServiceHealthState()
  const healthy = health?.status === 'healthy'
  let titleBadge
  if (loading) {
    titleBadge = <Skeleton className='h-5.5 w-16 rounded-full' />
  } else if (healthy) {
    const { label, tone } = healthState(health)
    titleBadge = (
      <Badge
        role='status'
        className='rounded-full'
        variant={tone}
      >
        {label}
      </Badge>
    )
  }

  return (
    <StandardPage
      className='gap-2'
      gridToolbar={gridToolbar}
    >
      <PageHeader
        {...(navigation ?? {
          section: { label: t('section'), href: '/admin' },
          trail: [{ label: t('trail'), href: '/platform/services' }]
        })}
        compact={false}
        title={title}
        titleBadge={titleBadge}
        breadcrumbRefresh={refresh}
        actions={actions}
      />
      <PageContent>
        {!loading && !healthy ? (
          <ServiceHealthNotice
            {...healthNotice}
            health={health}
          />
        ) : null}
        {children}
      </PageContent>
    </StandardPage>
  )
}

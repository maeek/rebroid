import type { ComponentProps, ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ServiceHealthNotice } from './service-health-notice'
import { useServiceHealthState } from './use-service-health-state'
import type { DisplayServiceHealth } from '@/shared/model/diagnostics/service-health'
import type { AppPath } from '@/shared/navigation/pages'

export const ServiceDetailLayout = ({
  page,
  refresh,
  children,
  health,
  healthNotice,
  loading = false,
  healthLoading = loading,
  gridToolbar = false
}: {
  page: AppPath
  refresh: ReactNode
  children: ReactNode
  health?: DisplayServiceHealth
  healthNotice?: Omit<ComponentProps<typeof ServiceHealthNotice>, 'health'>
  loading?: boolean
  /** The rest of the page may be in use while the health is still being read. */
  healthLoading?: boolean
  gridToolbar?: boolean
}) => {
  const healthState = useServiceHealthState()
  const healthy = health?.status === 'healthy'
  let titleBadge
  if (healthLoading) {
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
        page={page}
        compact={false}
        titleBadge={titleBadge}
        breadcrumbRefresh={refresh}
      />
      <PageContent>
        {!healthLoading && !healthy ? (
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

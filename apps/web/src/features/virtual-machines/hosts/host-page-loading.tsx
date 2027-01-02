'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { useRouteSection } from '@/hooks/use-route-section'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { dockerOnHosts } from '@/shared/model/features/host-features'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { BadgesSkeleton, BreadcrumbSkeleton, SettingsSkeleton } from '../loading/vm-skeletons'
import { virtualMachineHostsQueryKey } from './host-model'
import { hostPage, HostPageClient, HostSections } from './host-page-client'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

/** A host's page before its read: the host itself where this tab has read it, else its sections with their titles. */
export const HostPageLoading = () => {
  const t = useTranslations('virtualMachines.hosts')
  const view = useRouteSection<'docker' | 'settings'>(['docker', 'settings'])
  const { hostId } = useParams<{ hostId?: string }>()
  const { getFeature, isFeatureEnabled } = useFeatureFlags()
  const hosts = useQueryClient().getQueryData<VirtualMachineHost[]>(virtualMachineHostsQueryKey)
  if (hostId && hosts?.some(({ id }) => id === hostId))
    return (
      <HostPageClient
        hostId={hostId}
        view={view}
        featureEnabled={isFeatureEnabled('feature.virtual-machines')}
        {...dockerOnHosts(getFeature('feature.docker'))}
        remoteDesktopsEnabled={isFeatureEnabled('feature.remote-desktops')}
      />
    )
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page={view === 'overview' ? hostPage : `${hostPage}/${view}`}
        resource={<BreadcrumbSkeleton />}
        title={<PageTitleSkeleton />}
        leading={
          <ResourceTile
            type='host'
            size='page'
          />
        }
        badges={<BadgesSkeleton />}
      />
      <PageContent>
        {hostId ? (
          <HostSections
            hostId={hostId}
            view={view}
            docker={view === 'docker'}
          />
        ) : null}
        {view === 'settings' ? (
          <SettingsSkeleton groups={[2, 1, 1]} />
        ) : (
          <Section
            surface='panel'
            title={view === 'docker' ? t('views.docker') : t('overview.title')}
          >
            <DetailFields
              loading
              fields={loadingDetailFields(8)}
            />
          </Section>
        )}
      </PageContent>
    </StandardPage>
  )
}

'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { StateView } from '@/shared/ui/state-view'
import { EngineUnavailableNotice } from './engine-unavailable-notice'
import { SystemDetails } from './system-details'
import { ContainersSummary, HostSummary, SystemVitals } from './system-vitals'
import type { SystemResources } from '@/shared/contracts/system-resources'
import type { SystemStats } from '@/shared/contracts/system-stats'

export const SystemResourcesContent = ({
  systemUtilization,
  resources,
  resourcesError = false,
  systemError = false,
  isRefreshingSystem = false,
  refreshSystem = () => Promise.resolve(),
  isRefreshingResources = false,
  refreshResources = () => Promise.resolve(),
  loading = false,
  systemLoading = loading,
  resourcesLoading = loading,
  engineLeftOut = false,
  children
}: {
  systemUtilization?: SystemStats
  resources?: SystemResources
  resourcesError?: boolean
  systemError?: boolean
  isRefreshingSystem?: boolean
  refreshSystem?: () => Promise<void>
  isRefreshingResources?: boolean
  refreshResources?: () => Promise<void>
  loading?: boolean
  systemLoading?: boolean
  resourcesLoading?: boolean
  /** Shows the host alone, without a word about the container engine. */
  engineLeftOut?: boolean
  /** Rendered between the vitals and the reference details, such as the service list. */
  children?: ReactNode
}) => {
  const t = useTranslations('platformSystem.resources')
  const showEngine = !engineLeftOut && !resources?.unavailable
  // Without the engine its counts are zero and its sizes unknown: nothing to show as a reading.
  const engine = showEngine ? resources : undefined
  return (
    <div className='grid min-w-0 gap-4'>
      {!systemLoading && !resourcesLoading && systemError && !systemUtilization && !engine ? (
        <StateView
          scope='section'
          headingLevel={2}
          kind='unavailable'
          title={t('unavailableTitle')}
          description={t('unavailableDescription')}
          actions={[
            {
              label: t('retry'),
              pending: isRefreshingSystem || isRefreshingResources,
              pendingLabel: t('retrying'),
              onClick: () => {
                void Promise.all([refreshSystem(), refreshResources()])
              }
            }
          ]}
        />
      ) : (
        <div className='grid min-w-0 gap-4'>
          <HostSummary
            stats={systemUtilization}
            loading={systemLoading}
          />
          {systemError && (
            <Notice
              tone='warning'
              title={t('hostUnavailableTitle')}
              description={systemUtilization ? t('lastSample') : t('hostUnavailableDescription')}
              retry={{ pending: isRefreshingSystem, onRetry: () => void refreshSystem() }}
            />
          )}
          {resourcesError && !engineLeftOut && (
            <Notice
              tone='warning'
              title={engine ? t('containersStaleTitle') : t('containersUnavailableTitle')}
              description={engine ? t('lastSample') : t('containersUnavailableDescription')}
              retry={{ pending: isRefreshingResources, onRetry: () => void refreshResources() }}
            />
          )}
          {resources?.unavailable && !resourcesError && !engineLeftOut && (
            <EngineUnavailableNotice
              reason={resources.unavailable}
              missing='health'
              retry={
                resources.unavailable === 'container_engine_unavailable'
                  ? { pending: isRefreshingResources, onRetry: () => void refreshResources() }
                  : undefined
              }
            />
          )}
          <SystemVitals
            stats={systemUtilization}
            resources={engine}
            showStorage={showEngine}
            statsLoading={systemLoading}
            resourcesLoading={resourcesLoading}
          />
          {(resourcesLoading || engine) && (
            <ContainersSummary
              resources={engine}
              loading={resourcesLoading}
            />
          )}
        </div>
      )}
      {children}
      <SystemDetails
        stats={systemUtilization}
        resources={engine}
        statsLoading={systemLoading}
        resourcesLoading={resourcesLoading}
      />
    </div>
  )
}

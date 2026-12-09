'use client'

import type { ReactNode } from 'react'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { StateView } from '@/shared/ui/state-view'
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
  /** Rendered between the vitals and the reference details, such as the service list. */
  children?: ReactNode
}) => (
  <div className='grid min-w-0 gap-4'>
    {!systemLoading && !resourcesLoading && systemError && resourcesError && !systemUtilization && !resources ? (
      <StateView
        scope='section'
        headingLevel={2}
        kind='unavailable'
        title='Resources unavailable'
        description='Host and container resources could not be loaded. Try again in a moment.'
        actions={[
          {
            label: 'Try again',
            pending: isRefreshingSystem || isRefreshingResources,
            pendingLabel: 'Retrying…',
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
            title='Host resources unavailable'
            description={
              systemUtilization ? 'Showing the last available sample.' : 'Host statistics could not be loaded.'
            }
            actions={
              <MutationButton
                variant='ghost'
                pending={isRefreshingSystem}
                pendingLabel='Retrying…'
                onClick={() => void refreshSystem()}
              >
                Try again
              </MutationButton>
            }
          />
        )}
        {resourcesError && (
          <Notice
            tone='warning'
            title={resources ? 'Could not refresh container resources' : 'Container resources unavailable'}
            description={
              resources
                ? 'Showing the last available sample.'
                : 'Docker storage and container counts could not be loaded from the orchestrator.'
            }
            actions={
              <MutationButton
                variant='ghost'
                pending={isRefreshingResources}
                pendingLabel='Retrying…'
                onClick={() => void refreshResources()}
              >
                Try again
              </MutationButton>
            }
          />
        )}
        <SystemVitals
          stats={systemUtilization}
          resources={resources}
          statsLoading={systemLoading}
          resourcesLoading={resourcesLoading}
        />
        {(resourcesLoading || resources) && (
          <ContainersSummary
            resources={resources}
            loading={resourcesLoading}
          />
        )}
      </div>
    )}
    {children}
    <SystemDetails
      stats={systemUtilization}
      resources={resources}
      statsLoading={systemLoading}
      resourcesLoading={resourcesLoading}
    />
  </div>
)

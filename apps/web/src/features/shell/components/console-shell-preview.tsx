'use client'

import { useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { pollingQueryKey } from '@/hooks/use-polling-query'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { recentAppsQueryName } from '@/shared/model/recent-apps/recent-apps'
import { usagePreviewFeatures } from '@/shared/testing/preview-features'
import { PageHeader } from '@/shared/ui/page/page-header'
import { NotificationPanel } from '../notification-center/center-panel'
import { ProtectedShell } from './protected-shell'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { ShellUser } from '@/shared/contracts/shell-user'

const user: ShellUser = {
  name: 'Preview operator',
  isPlatformAdmin: true,
  canBrowseApks: true,
  canReviewApks: true,
  canInspectRuns: true,
  permittedKinds: ['android'],
  canManageWorkflows: true,
  avatarDataUrl: null
}

const defaultManifest: FeatureFlagManifest = { revision: 1, features: usagePreviewFeatures }

export const ConsoleShellPreview = ({
  initialSidebarCollapsed,
  enableQueries = false,
  canEnrollExternalDevices = false,
  manifest = defaultManifest,
  recentApps,
  children,
  shortcuts
}: {
  enableQueries?: boolean
  canEnrollExternalDevices?: boolean
  initialSidebarCollapsed?: boolean
  manifest?: FeatureFlagManifest
  recentApps?: RecentApp[]
  shortcuts?: ReactNode
  children?: ReactNode
}) => {
  const [client] = useState(() => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: enableQueries } } })
    if (recentApps) queryClient.setQueryData(pollingQueryKey(recentAppsQueryName), recentApps)
    return queryClient
  })
  return (
    <QueryClientProvider client={client}>
      <FeatureFlagsProvider manifest={manifest}>
        <ProtectedShell
          user={{ ...user, permittedKinds: canEnrollExternalDevices ? ['android', 'external'] : user.permittedKinds }}
          shortcuts={shortcuts}
          initialSidebarCollapsed={initialSidebarCollapsed}
          pollNavigation={false}
        >
          {children ?? (
            <PageHeader
              page='/admin/docker/containers/[hostId]/[id]'
              title={'rebroid-runtime-' + 'inventory-worker-'.repeat(8)}
              // Fixture content for the shell layout preview; it is not product copy.
              actions={
                <>
                  <Button variant='secondary'>{'Stop'}</Button>
                  <Button variant='danger'>{'Remove'}</Button>
                </>
              }
            />
          )}
        </ProtectedShell>
        <NotificationPanel withJobs={user.isPlatformAdmin} />
      </FeatureFlagsProvider>
    </QueryClientProvider>
  )
}

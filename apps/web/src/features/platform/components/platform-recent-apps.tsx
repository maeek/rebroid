'use client'

import { useEffect, type ReactNode } from 'react'
import { IconArrowRight } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { getBff } from '@/lib/http/bff'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { recentAppsUpdatedEvent } from '@/shared/model/recent-apps/recent-apps'
import { AppGalleryCard } from '@/shared/ui/app-icon/app-gallery-card'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { RecentApp } from '@/shared/contracts/recent-app'

export const recentlyOpenedAppsQueryKey = (ownerId: string) => ['applications', 'recently-opened', ownerId] as const

export const PlatformRecentApps = ({ ownerId }: { ownerId: string }) => {
  const queryClient = useQueryClient()
  const { data, isPending, isError } = useQuery({
    queryKey: recentlyOpenedAppsQueryKey(ownerId),
    queryFn: ({ signal }) => getBff<RecentApp[]>('/api/bff/devices/recent', signal),
    refetchInterval: query => {
      const apps = query.state.data
      if (apps?.some(app => app.status === 'running' && app.canViewSnapshot)) return 5_000
      return apps?.some(app => app.canViewSnapshot) ? 15_000 : false
    }
  })
  useEffect(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: recentlyOpenedAppsQueryKey(ownerId) })
    window.addEventListener(recentAppsUpdatedEvent, refresh)
    return () => window.removeEventListener(recentAppsUpdatedEvent, refresh)
  }, [queryClient, ownerId])
  return (
    <PlatformRecentAppsContent
      apps={data}
      loading={isPending}
      error={isError}
    />
  )
}

export const PlatformRecentAppsContent = ({
  apps,
  loading = false,
  error = false
}: {
  apps?: RecentApp[]
  loading?: boolean
  error?: boolean
}) => {
  let content: ReactNode = (
    <p className={`${panelSurfaceClassName} p-4 text-sm text-foreground-muted`}>
      {error
        ? 'Recently opened devices could not be loaded. Refresh Overview to try again.'
        : `Once you open a ${inventoryLabels.managedItem} or external device, you can find it here.`}
    </p>
  )
  if (loading) {
    content = (
      <div
        role='status'
        aria-label='Loading recently opened devices'
      >
        <ul
          aria-label='Recently opened devices'
          className='grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-3'
        >
          {Array.from({ length: 5 }, (_, index) => (
            <AppGalleryCard key={index} />
          ))}
        </ul>
      </div>
    )
  } else if (apps?.length) {
    content = (
      <ul
        aria-label='Recently opened devices'
        className='grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-3'
      >
        {apps.map(app => (
          <AppGalleryCard
            key={app.id}
            app={app}
          />
        ))}
      </ul>
    )
  }

  return (
    <Section
      surface='plain'
      contentClassName='gap-3'
      title='Recently opened'
      headingSpacing='compact'
      titleClassName='items-center'
      actions={
        <ResourceLink
          href='/devices'
          className='inline-flex min-h-11 items-center gap-1 whitespace-nowrap text-sm font-medium'
        >
          {inventoryLabels.managed}{' '}
          <IconArrowRight
            className='size-4'
            aria-hidden='true'
          />
        </ResourceLink>
      }
    >
      {error && apps?.length ? (
        <Notice
          tone='warning'
          title='Recently opened devices could not be refreshed'
          description='Showing the last loaded devices. Refresh Overview to try again.'
        />
      ) : null}
      {content}
    </Section>
  )
}

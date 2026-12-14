'use client'

import { useEffect, type ReactNode } from 'react'
import { IconArrowRight } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { getBff } from '@/lib/http/bff'
import { canShowLiveSnapshot } from '@/shared/model/applications/app-gallery-status'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { resolveDeviceScreenRatio, useDeviceScreenRatios } from '@/shared/model/devices/device-screen-ratio'
import { recentAppsUpdatedEvent } from '@/shared/model/recent-apps/recent-apps'
import { AppGalleryCard } from '@/shared/ui/app-icon/app-gallery-card'
import { AppGalleryGrid } from '@/shared/ui/app-icon/app-gallery-grid'
import { DeviceGallery, DeviceGalleryTile, type DeviceGalleryItem } from '@/shared/ui/app-icon/device-gallery'
import { AddDeviceTile } from '@/shared/ui/device-frame/add-device-tile'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { RecentApp } from '@/shared/contracts/recent-app'

export const recentlyOpenedAppsQueryKey = (ownerId: string) => ['applications', 'recently-opened', ownerId] as const

export const useRecentApps = (ownerId: string) => {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: recentlyOpenedAppsQueryKey(ownerId),
    queryFn: ({ signal }) => getBff<RecentApp[]>('/api/bff/devices/recent', signal),
    refetchInterval: current => {
      const apps = current.state.data
      if (apps?.some(canShowLiveSnapshot)) return 5_000
      return apps?.some(app => app.canViewSnapshot) ? 15_000 : false
    }
  })
  useEffect(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: recentlyOpenedAppsQueryKey(ownerId) })
    window.addEventListener(recentAppsUpdatedEvent, refresh)
    return () => window.removeEventListener(recentAppsUpdatedEvent, refresh)
  }, [queryClient, ownerId])
  return query
}

export type OverviewAddDevice = { href: string; label: string }

export const PlatformRecentAppsContent = ({
  apps,
  addDevice,
  loading = false,
  error = false
}: {
  apps?: RecentApp[]
  addDevice?: OverviewAddDevice | null
  loading?: boolean
  error?: boolean
}) => {
  const screenRatios = useDeviceScreenRatios()
  const addTile: DeviceGalleryItem[] = addDevice
    ? [
        {
          key: 'add',
          ratio: 'compact',
          node: (
            <AddDeviceTile
              href={addDevice.href}
              label={addDevice.label}
            />
          )
        }
      ]
    : []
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
        <AppGalleryGrid label='Recently opened devices'>
          {Array.from({ length: 4 }, (_, index) => (
            <AppGalleryCard
              key={index}
              launcher
            />
          ))}
        </AppGalleryGrid>
      </div>
    )
  } else if (apps?.length) {
    content = (
      <DeviceGallery
        label='Recently opened devices'
        items={[
          ...apps.map(app => ({
            key: app.id,
            ratio: resolveDeviceScreenRatio(screenRatios[app.id], app.displaySize),
            node: (
              <DeviceGalleryTile>
                <AppGalleryCard
                  as='div'
                  app={app}
                  launcher
                />
              </DeviceGalleryTile>
            )
          })),
          ...addTile
        ]}
      />
    )
  } else if (addTile.length && !error) {
    content = (
      <DeviceGallery
        label='Recently opened devices'
        items={addTile}
      />
    )
  }

  return (
    <Section
      surface='plain'
      contentClassName='gap-3'
      title='Recent devices'
      headingSpacing='compact'
      titleClassName='items-center'
      actions={
        <ResourceLink
          href='/devices'
          className='inline-flex min-h-11 items-center gap-1 whitespace-nowrap text-sm'
        >
          All devices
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

'use client'

import { useEffect, type ReactNode } from 'react'
import { IconArrowRight } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { getBff } from '@/lib/http/bff'
import { canShowLiveSnapshot } from '@/shared/model/applications/app-gallery-status'
import { resolveDeviceScreenRatio, useDeviceScreenRatios } from '@/shared/model/devices/device-screen-ratio'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { recentAppsUpdatedEvent } from '@/shared/model/recent-apps/recent-apps'
import { pagePath } from '@/shared/navigation/path'
import { AppGalleryCard } from '@/shared/ui/app-icon/app-gallery-card'
import { AppGalleryGrid } from '@/shared/ui/app-icon/app-gallery-grid'
import { DeviceGallery, DeviceGalleryTile, type DeviceGalleryItem } from '@/shared/ui/app-icon/device-gallery'
import { desktopFrameRatio } from '@/shared/ui/desktop-frame/desktop-frame'
import { AddDeviceTile } from '@/shared/ui/device-frame/add-device-tile'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { Route } from 'next'

export const recentlyOpenedAppsQueryKey = (ownerId: string) => ['applications', 'recently-opened', ownerId] as const

export const useRecentApps = (ownerId: string) => {
  const queryClient = useQueryClient()
  const live = useLiveQueryOptions(['devices', 'virtual-machines'], false)
  const query = useQuery({
    queryKey: recentlyOpenedAppsQueryKey(ownerId),
    queryFn: ({ signal }) => getBff<RecentApp[]>('/api/bff/devices/recent', signal),
    ...live,
    refetchInterval: current => {
      if (live.refetchInterval) return live.refetchInterval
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

export type OverviewAddDevice = { href: Route; label: string }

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
  const t = useTranslations('platform.overview.recent')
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
      {error ? t('loadFailed') : t('empty')}
    </p>
  )
  if (loading) {
    content = (
      <div
        role='status'
        aria-label={t('loading')}
      >
        <AppGalleryGrid label={t('galleryLabel')}>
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
        label={t('galleryLabel')}
        items={[
          ...apps.map(app => ({
            key: app.id,
            ratio: app.vm ? desktopFrameRatio : resolveDeviceScreenRatio(screenRatios[app.id], app.displaySize),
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
        label={t('galleryLabel')}
        items={addTile}
      />
    )
  }

  return (
    <Section
      surface='plain'
      contentClassName='gap-3'
      title={t('title')}
      headingSpacing='compact'
      titleClassName='items-center'
      actions={
        <ResourceLink
          href={pagePath('/machines')}
          className='inline-flex min-h-11 items-center gap-1 whitespace-nowrap text-sm'
        >
          {t('allDevices')}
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
          title={t('refreshFailedTitle')}
          description={t('refreshFailedDescription')}
        />
      ) : null}
      {content}
    </Section>
  )
}

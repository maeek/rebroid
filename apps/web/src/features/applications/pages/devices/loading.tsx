'use client'

import { IconPlus } from '@tabler/icons-react'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { AppGalleryCard } from '@/shared/ui/app-icon/app-gallery-card'
import { AppGalleryGrid } from '@/shared/ui/app-icon/app-gallery-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

const noop = () => {}
export function DevicesLoading() {
  const params = useSearchParams()
  const gallery = params.get('view') !== 'list'
  const source = params.get('source')
  return (
    <DataGridWorkspace
      disabled
      toolbarLayout='compact'
      search={params.get('q') ?? ''}
      searchPlaceholder='Search devices'
      searchLabel='Search by device name, APK, or package'
      onSearchChange={noop}
      onSearch={noop}
      filterButton={{ label: 'Filter & sort' }}
      filters={<Skeleton className='h-9' />}
      refresh={
        <PlatformPageRefreshButton
          disabled
          label='Refresh devices'
          onRefresh={noop}
        />
      }
      renderPage={(toolbar, content) => (
        <StandardPage>
          <PageHeader
            section={{ label: 'Devices' }}
            compact
            title='Devices'
            subtitle={
              <div className='flex h-5 items-center'>
                <Skeleton className='h-3 w-16' />
              </div>
            }
            breadcrumbTools={toolbar}
            actions={
              <Button disabled>
                <IconPlus aria-hidden />
                Add device
              </Button>
            }
          />
          <PageContent>{content}</PageContent>
        </StandardPage>
      )}
    >
      <div
        role='status'
        aria-label='Loading devices'
        className='grid min-w-0 gap-3'
      >
        <div className='grid min-w-0 gap-7'>
          {source !== 'external' && (
            <section
              aria-label='Virtual devices'
              className='@container/gallery grid min-w-0 gap-3'
            >
              <div className='flex h-[calc(var(--page-header-control-size)+0.5rem)] items-center gap-2'>
                <h2 className='font-medium'>Virtual devices</h2>
                <Skeleton className='h-(--page-header-control-size) w-20' />
              </div>
              {gallery ? (
                <AppGalleryGrid label='Virtual devices'>
                  {[0, 1, 2].map(position => (
                    <AppGalleryCard
                      key={position}
                      launcher
                    />
                  ))}
                </AppGalleryGrid>
              ) : (
                <Skeleton className='h-16' />
              )}
            </section>
          )}
          {source !== 'managed' && (
            <section
              aria-label='External devices'
              className='@container/gallery grid min-w-0 gap-3'
            >
              <h2 className='font-medium'>External devices</h2>
              {gallery ? (
                <AppGalleryGrid label='External devices'>
                  {[0, 1, 2].map(position => (
                    <AppGalleryCard
                      key={position}
                      launcher
                    />
                  ))}
                </AppGalleryGrid>
              ) : (
                <Skeleton className='h-16' />
              )}
            </section>
          )}
        </div>
      </div>
    </DataGridWorkspace>
  )
}

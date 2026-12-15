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
      search={{
        value: params.get('q') ?? '',
        scope: 'devices',
        placeholder: 'Search devices',
        label: 'Search by device name, APK, or package',
        onChange: noop,
        onSubmit: noop
      }}
      filter={{ button: { label: 'Filter & sort' }, content: <Skeleton className='h-9' /> }}
      disabled
      toolbarLayout='compact'
      refresh={
        <PlatformPageRefreshButton
          disabled
          label='Refresh devices'
          onRefresh={noop}
        />
      }
    >
      <div
        role='status'
        aria-label='Loading devices'
        className='grid min-w-0 gap-3'
      >
        {gallery ? (
          <section
            aria-label='Devices'
            className='@container/gallery grid min-w-0 gap-3'
          >
            {source !== 'external' && (
              <div className='flex h-[calc(var(--page-header-control-size)+0.5rem)] items-center'>
                <Skeleton className='h-(--page-header-control-size) w-20' />
              </div>
            )}
            <AppGalleryGrid label='Devices'>
              {[0, 1, 2, 3].map(position => (
                <AppGalleryCard
                  key={position}
                  launcher
                />
              ))}
            </AppGalleryGrid>
          </section>
        ) : (
          <div className='grid min-w-0 gap-7'>
            {source !== 'external' && (
              <section
                aria-label='Virtual devices'
                className='grid min-w-0 gap-3'
              >
                <div className='flex h-[calc(var(--page-header-control-size)+0.5rem)] items-center gap-2'>
                  <h2 className='font-medium'>Virtual devices</h2>
                  <Skeleton className='h-(--page-header-control-size) w-20' />
                </div>
                <Skeleton className='h-16' />
              </section>
            )}
            {source !== 'managed' && (
              <section
                aria-label='External devices'
                className='grid min-w-0 gap-3'
              >
                <h2 className='font-medium'>External devices</h2>
                <Skeleton className='h-16' />
              </section>
            )}
          </div>
        )}
      </div>
    </DataGridWorkspace>
  )
}

import { Skeleton } from '@/components/ui/skeleton'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { AppStatusIndicator } from '@/shared/ui/app-icon/app-status-indicator'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import type { RecentApp } from '@/shared/contracts/recent-app'

export type AppGalleryCardData = Pick<
  RecentApp,
  'id' | 'name' | 'icon' | 'status' | 'statusLabel' | 'ownerDisplayName' | 'canClone' | 'canViewSnapshot'
> & { href?: string; connectionHref?: string; kindLabel?: string }

function RecentDeviceArtwork({ app }: { app: AppGalleryCardData }) {
  if (app.connectionHref) return <ExternalDeviceArtwork className='size-10' />
  return (
    <AppIcon
      appName={app.name}
      icon={app.icon}
      className='size-10 shrink-0'
    />
  )
}

export const AppGalleryTile = ({ app }: { app?: AppGalleryCardData }) => (
  <div className='flex min-h-[4.75rem] min-w-0 items-center gap-3 py-4 pl-4 pr-12 text-left touch:pr-14'>
    {app ? <RecentDeviceArtwork app={app} /> : <Skeleton className='size-10 shrink-0' />}
    {app ? (
      <div className='grid min-w-0 flex-1 gap-1'>
        <div className='flex min-w-0 items-baseline gap-2'>
          <span
            className='truncate text-sm font-medium'
            title={app.name}
          >
            {app.name}
          </span>
          {app.kindLabel ? (
            <span className='shrink-0 text-xs text-foreground-muted'>{app.kindLabel}</span>
          ) : app.ownerDisplayName ? (
            <span
              className='max-w-[50%] shrink-0 truncate text-xs text-foreground-muted'
              title={app.ownerDisplayName}
            >
              {app.ownerDisplayName}
            </span>
          ) : null}
        </div>
        <div className='flex h-5 min-w-0 items-center gap-2'>
          {app.ownerDisplayName ? (
            <span className='shrink-0 border-r border-surface-border pr-2 text-xs text-foreground-muted'>
              Administrator view
            </span>
          ) : null}
          {app.status ? (
            <AppStatusIndicator
              status={app.status}
              label={app.statusLabel ?? app.status}
            />
          ) : app.statusLabel ? (
            <span className='truncate text-xs text-foreground-muted'>{app.statusLabel}</span>
          ) : null}
        </div>
      </div>
    ) : (
      <div className='grid min-w-0 gap-1'>
        <Skeleton className='h-4 w-24 max-w-full' />
        <Skeleton className='h-3 w-14' />
      </div>
    )}
  </div>
)

export function VirtualDeviceTile({ app }: { app?: AppGalleryCardData }) {
  return (
    <div className='flex w-full min-w-0 flex-col items-center rounded-panel px-1.5 pt-5 pb-2 text-center'>
      {app ? (
        <AppIcon
          appName={app.name}
          icon={app.icon}
          className='size-14 shrink-0 text-lg'
        />
      ) : (
        <Skeleton className='size-14 rounded-[24%]' />
      )}
      {app ? (
        <>
          <span
            className='mt-2 block w-full truncate text-sm font-medium leading-5'
            title={app.name}
          >
            {app.name}
          </span>
          <span className='flex h-5 max-w-full items-center justify-center'>
            {app.status && (
              <AppStatusIndicator
                variant='text'
                status={app.status}
                label={app.statusLabel ?? app.status}
              />
            )}
          </span>
          {app.ownerDisplayName && (
            <span
              className='block w-full truncate text-xs text-foreground-muted'
              title={app.ownerDisplayName}
            >
              {app.ownerDisplayName}
            </span>
          )}
        </>
      ) : (
        <>
          <div className='mt-2 grid h-5 place-items-center'>
            <Skeleton className='h-3 w-16' />
          </div>
          <div className='grid h-5 place-items-center'>
            <Skeleton className='h-2.5 w-10' />
          </div>
        </>
      )}
    </div>
  )
}

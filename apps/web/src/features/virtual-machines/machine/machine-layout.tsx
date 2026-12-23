'use client'

import { useContext, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import {
  virtualMachinePage,
  virtualMachineViewHref,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { AppDeviceLayout } from '@/shared/ui/device-page/app-device-layout'
import { AppIconSkeleton } from '@/shared/ui/device-page/app-icon-skeleton'
import { AppResourceLayout } from '@/shared/ui/device-page/app-resource-layout'
import { MobileDeviceActionSlot, MobileDeviceViewerButton } from '@/shared/ui/device-page/mobile-device-action-slot'
import { MachineDocumentIdentity } from '@/shared/ui/machine-icon/machine-document-identity'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { PageHeadingRow } from '@/shared/ui/page/page-heading-row'
import { ScreenMorph } from '@/shared/ui/screen-morph'
import { MachineViewNavigation } from './machine-view-navigation'

export type MachineIdentity = {
  hostId: string
  uuid: string
  name: string
  icon: string | null
  /** The state badge in its heading form and in its text form for the phone header. */
  badge: ReactNode
  textBadge: ReactNode
  host: string
  /** The refresh control in the breadcrumb row. */
  refresh?: ReactNode
}

const Heading = ({ identity, actions }: { identity?: MachineIdentity; actions?: ReactNode }) => {
  const t = useTranslations('virtualMachines.machine.header')
  const mobileActions = useContext(MobileDeviceActionSlot)
  // On phones the actions move into the breadcrumb row, which already names the machine.
  if (mobileActions) return actions ? createPortal(actions, mobileActions) : null
  return (
    <PageHeadingRow
      actions={actions}
      className='device-heading w-full shrink-0'
      titleClassName='flex-[1_1_5rem]'
    >
      <div className='flex min-h-12 w-full min-w-0 items-start gap-2.5 sm:min-h-12.5 sm:gap-4'>
        {identity ? (
          <MachineIconTile
            icon={identity.icon}
            className='size-12 shrink-0 rounded-[24%]'
            glyphClassName='size-7'
          />
        ) : (
          <AppIconSkeleton className='size-12 shrink-0' />
        )}
        <div className='flex min-w-0 flex-1 flex-col items-start gap-1'>
          <h1
            className='max-w-full truncate text-xl/6 font-medium'
            title={identity?.name}
          >
            {identity ? (
              identity.name
            ) : (
              <Skeleton
                as='span'
                className='block h-6 w-36 max-w-full'
              />
            )}
          </h1>
          {identity ? (
            <div className='flex min-h-5 min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground-muted'>
              {identity.badge}
              <span className='min-w-0 truncate'>{t('host', { name: identity.host })}</span>
            </div>
          ) : (
            <Skeleton className='h-5 w-32' />
          )}
        </div>
      </div>
    </PageHeadingRow>
  )
}

const Sections = ({
  identity,
  view,
  views,
  loading
}: {
  identity?: MachineIdentity
  view: VirtualMachineView
  views: readonly VirtualMachineView[]
  loading: boolean
}) => {
  const leadingAction = useContext(MobileDeviceViewerButton)
  if (loading || !identity) {
    return (
      <div
        aria-hidden
        className='flex min-h-11 items-center gap-5 overflow-hidden px-3'
      >
        {['w-16', 'w-16', 'w-12', 'w-20', 'w-16', 'w-14'].map((width, index) => (
          <Skeleton
            key={index}
            className={cn('h-4 shrink-0', width)}
          />
        ))}
      </div>
    )
  }
  return (
    <MachineViewNavigation
      views={views}
      view={view}
      leadingAction={leadingAction}
      hrefFor={item => virtualMachineViewHref(identity.hostId, identity.uuid, item)}
    />
  )
}

/** The console stays docked above every section on desktop, so switching sections keeps it connected; phones give it its own pane. */
export const MachineLayout = ({
  identity,
  actions,
  views,
  view,
  viewer,
  viewerOnDesktop,
  children,
  initialPane = 'section',
  loading = false,
  screen
}: {
  identity?: MachineIdentity
  actions?: ReactNode
  views: readonly VirtualMachineView[]
  view: VirtualMachineView
  viewer: ReactNode
  /** Off while `viewer` is only a message, which phones show in the console's pane. */
  viewerOnDesktop?: boolean
  children: ReactNode
  initialPane?: 'device' | 'section'
  loading?: boolean
  /** The machine whose page loads, before its identity is known. */
  screen?: { hostId: string; uuid: string }
}) => {
  const t = useTranslations('virtualMachines.machine.layout')
  const tViews = useTranslations('virtualMachines.machine.views')
  return (
    <AppDeviceLayout
      page={virtualMachinePage(view)}
      key={identity ? `${identity.hostId}/${identity.uuid}` : undefined}
      view={view}
      placement='top'
      viewerOnDesktop={viewerOnDesktop}
      initialPane={initialPane}
      liveScreenAvailable
      loading={loading}
      machine={
        identity
          ? {
              name: identity.name,
              icon: (
                <MachineIconTile
                  icon={identity.icon}
                  compact
                />
              ),
              status: identity.textBadge,
              refresh: identity.refresh,
              labels: {
                workspace: t('sections'),
                viewer: t('console'),
                viewerTitle: t('openConsole'),
                screen: t('console'),
                back: t('backTo', { view: tViews(view) }),
                screenTitle: t('machine')
              }
            }
          : undefined
      }
      viewer={
        <ScreenMorph machine={screen ?? identity ?? null}>
          <div className='w-full min-w-0'>{viewer}</div>
        </ScreenMorph>
      }
    >
      {identity ? (
        <MachineDocumentIdentity
          title={identity.name}
          icon={identity.icon}
        />
      ) : null}
      <AppResourceLayout
        heading={
          <Heading
            identity={identity}
            actions={actions}
          />
        }
        navigation={
          <Sections
            identity={identity}
            view={view}
            views={views}
            loading={loading}
          />
        }
        status={null}
      >
        {children}
      </AppResourceLayout>
    </AppDeviceLayout>
  )
}

'use client'

import { useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { MachineDocumentIdentity } from '@/shared/ui/machine-icon/machine-document-identity'
import { displayNameLength } from '@/shared/model/input-limits'
import { EditableTitle } from '@/shared/ui/page/editable-title'
import { PageHeadingRow } from '@/shared/ui/page/page-heading-row'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { ScreenMorph } from '@/shared/ui/screen-morph'
import { AppDeviceLayout, type MachineLayoutIdentity } from './app-device-layout'
import { AppIconSkeleton } from './app-icon-skeleton'
import { AppResourceLayout } from './app-resource-layout'
import { MobileDeviceActionSlot, MobileDeviceViewerButton } from './mobile-device-action-slot'
import type { AppPath } from '@/shared/navigation/pages'
import type { Route } from 'next'

export type MachinePageIdentity = {
  /** Another one is another machine, whose page starts over. */
  key: string
  name: string
  /** Lets a click on the name change it, for an account that may. */
  onRename?: (name: string) => Promise<void>
  /** The longest name this kind of machine takes. */
  nameMaxLength?: number
  /** The machine's icon and colour, for the browser's tab. */
  icon: string | null
  color: string | null
  /** Its tile, 48 pixels wide beside the heading and compact in the bar of a phone. */
  tile: { heading: ReactNode; compact: ReactNode }
  /** The state in the heading, and as text in the bar of a phone. */
  badge: ReactNode
  textBadge: ReactNode
  /** What else the heading says about it, such as where it runs. */
  detail?: ReactNode
  /** The refresh control in the breadcrumb row. */
  refresh?: ReactNode
}

export type MachinePageSection = { id: string; label: string; href: Route; current: boolean }

export type MachinePageLabels = MachineLayoutIdentity['labels']

/** The size of the tile beside a machine's heading. */
export const headingTileClassName = 'size-12 shrink-0 rounded-[24%]'

const Heading = ({ identity, actions }: { identity?: MachinePageIdentity; actions?: ReactNode }) => {
  const t = useTranslations('sharedUi.editableTitle')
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
        {identity ? identity.tile.heading : <AppIconSkeleton className='size-12 shrink-0' />}
        <div className='flex min-w-0 flex-1 flex-col items-start gap-1'>
          <h1
            className='max-w-full truncate text-xl/6 font-medium'
            title={identity?.name}
          >
            {identity ? (
              <EditableTitle
                title={identity.name}
                label={t('name')}
                maxLength={identity.nameMaxLength ?? displayNameLength.max}
                onRename={identity.onRename}
              />
            ) : (
              <Skeleton
                as='span'
                className='block h-6 w-36 max-w-full'
              />
            )}
          </h1>
          {identity ? (
            <div className='flex min-h-5 max-w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground-muted'>
              {identity.badge}
              {identity.detail ? <span className='min-w-0 truncate'>{identity.detail}</span> : null}
            </div>
          ) : (
            <Skeleton className='h-5 w-32' />
          )}
        </div>
      </div>
    </PageHeadingRow>
  )
}

const loadingSectionWidths = ['w-16', 'w-16', 'w-12', 'w-20', 'w-16', 'w-14']

const Sections = ({
  label,
  sections,
  loading
}: {
  label: string
  sections: readonly MachinePageSection[]
  /** How many sections to hold a place for, or null once they are known. */
  loading: number | null
}) => {
  const leadingAction = useContext(MobileDeviceViewerButton)
  if (loading !== null) {
    return (
      <div
        aria-hidden
        className='flex min-h-11 items-center gap-5 overflow-hidden px-3 max-lg:min-h-14 max-lg:px-0'
      >
        <Skeleton className='h-9 w-24 shrink-0 rounded-full lg:hidden' />
        {loadingSectionWidths.slice(0, loading).map((width, index) => (
          <Skeleton
            key={index}
            className={cn('h-4 shrink-0', width)}
          />
        ))}
      </div>
    )
  }
  return (
    <ResourceNavigation
      label={label}
      preserveScroll
      leadingAction={leadingAction}
      items={[...sections]}
    />
  )
}

/**
 * The page of a machine with a screen of its own, the same for each kind: its screen docked above every section on
 * desktop, so it stays connected between them, and in a pane of its own on phones, which show the page first.
 */
export const MachinePageLayout = ({
  page,
  identity,
  labels,
  sections,
  view,
  actions,
  viewer,
  viewerOnDesktop,
  initialPane = 'section',
  loadingSections,
  morph = null,
  children
}: {
  page: AppPath
  /** Left out while the page loads. */
  identity?: MachinePageIdentity
  labels: MachinePageLabels
  sections: readonly MachinePageSection[]
  /** The open section, which keeps its own scroll position. */
  view: string
  actions?: ReactNode
  viewer: ReactNode
  /** Off while `viewer` is only a message, which phones show in the screen's pane. */
  viewerOnDesktop?: boolean
  initialPane?: 'device' | 'section'
  /** How many sections the loading page holds a place for. */
  loadingSections?: number
  /** The machine whose small screen in the lists grows into this one. */
  morph?: { hostId: string; uuid: string } | null
  children: ReactNode
}) => {
  const loading = loadingSections !== undefined
  return (
    <AppDeviceLayout
      page={page}
      key={identity?.key}
      view={view}
      placement='top'
      viewerOnDesktop={viewerOnDesktop}
      initialPane={initialPane}
      liveScreenAvailable
      loading={loading}
      machine={
        identity && {
          name: identity.name,
          icon: identity.tile.compact,
          status: identity.textBadge,
          refresh: identity.refresh,
          labels
        }
      }
      viewer={
        <ScreenMorph machine={morph}>
          <div className='w-full min-w-0 max-lg:h-full'>{viewer}</div>
        </ScreenMorph>
      }
    >
      {identity ? (
        <MachineDocumentIdentity
          title={identity.name}
          icon={identity.icon}
          color={identity.color}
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
            label={labels.workspace}
            sections={sections}
            loading={loadingSections ?? null}
          />
        }
        status={null}
      >
        {children}
      </AppResourceLayout>
    </AppDeviceLayout>
  )
}

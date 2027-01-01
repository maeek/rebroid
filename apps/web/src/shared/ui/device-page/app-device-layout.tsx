'use client'

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { IconChevronLeft, IconDeviceDesktop, IconDeviceMobile } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useBackLayer } from '@/hooks/use-back-layer'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { cn } from '@/lib/utils'
import { getAppStatusKey } from '@/shared/model/applications/app-status-label'
import { useViewerPlacement } from '@/shared/model/settings/viewer-placement-context'
import { deviceRef } from '@/shared/model/workflows/machine-refs'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { AppStatusIndicator } from '@/shared/ui/app-icon/app-status-indicator'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { useAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { MachineRunMark } from '@/shared/ui/machine-state/machine-run-mark'
import { PageActionBar, PageBarButton, PageBarPlacesContext, PageBarSlot } from '@/shared/ui/page/page-action-bar'
import { PageBreadcrumbRow, PageHomeLink, pageBackButtonClassName } from '@/shared/ui/page/page-breadcrumbs'
import { PageTrail } from '@/shared/ui/page/page-trail'
import { AppIconSkeleton } from './app-icon-skeleton'
import { AppViewerPlacementButton } from './app-viewer-placement-button'
import { DisplayViewerVisibility } from './display-viewer-visibility'
import { MobileDeviceActionSlot } from './mobile-device-action-slot'
import { ShowMachineScreen } from './show-machine-screen'
import { useSideViewerFits } from './use-side-viewer-fits'
import { useViewerBarPlaces, ViewerBar } from './viewer-bar'
import { ViewerTopBar } from './viewer-top-bar'
import type { AndroidApplicationLifecycleStage, AndroidApplicationStatus } from '@/shared/contracts/application'
import type { AppResourceView } from '@/shared/model/applications/app-resource-links'
import type { AppPath } from '@/shared/navigation/pages'

type WorkspaceView = AppResourceView | 'connection' | (string & {})

type MobilePane = 'device' | 'section'

/** A machine that is not an Android device: its identity and the words the layout needs around its screen. */
export type MachineLayoutIdentity = {
  name: string
  icon: ReactNode
  status: ReactNode
  /** A refresh control at the end of the breadcrumb row. */
  refresh?: ReactNode
  labels: {
    /** Names the group of section links. */
    workspace: string
    /** The button in a phone's bar that opens the screen pane. */
    viewer: string
    viewerTitle: string
    /** Names the screen pane. */
    screen: string
    /** The phone back button, given the section it returns to. */
    back: string
    /** The title in the screen pane's phone header. */
    screenTitle: string
  }
}

export const AppDeviceLayout = ({
  page,
  app,
  externalDevice,
  initialPane = 'section',
  liveScreenAvailable = false,
  machine,
  placement: forcedPlacement,
  viewerOnDesktop = true,
  children,
  viewer,
  view,
  contained = false,
  loading = false
}: {
  page: AppPath
  app?: {
    id?: string
    name: string
    icon: string | null
    status: AndroidApplicationStatus
    lifecycleStage: AndroidApplicationLifecycleStage
  }
  externalDevice?: { id?: string; name: string; status: string }
  initialPane?: MobilePane
  liveScreenAvailable?: boolean
  /** Another kind of machine, drawn in place of the device or app identity. */
  machine?: MachineLayoutIdentity
  /** Pins the screen's placement and hides the toggle. */
  placement?: 'top'
  /** Off while there is no screen to show, only a message for the phone's screen pane. The page then starts with its heading. */
  viewerOnDesktop?: boolean
  children: ReactNode
  viewer: ReactNode
  view: WorkspaceView
  contained?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('applications.detail')
  const statusLabel = useAppStatusLabel()
  const { placement, setPlacement } = useViewerPlacement()
  const isDesktop = useDesktopViewport()
  const panelId = useId()
  const [activePane, setActivePane] = useState({ view, initialPane, pane: initialPane })
  const name = externalDevice?.name ?? app?.name ?? machine?.name
  const changed = activePane.view !== view || activePane.initialPane !== initialPane
  const pane = changed ? initialPane : activePane.pane
  if (changed) setActivePane({ view, initialPane, pane })
  const sectionScroll = useRef<Partial<Record<WorkspaceView, number>>>({})
  const deviceScroll = useRef(0)
  const restoreScroll = useRef<number | null>(null)
  const deviceButton = useRef<HTMLButtonElement>(null)
  const exitButton = useRef<HTMLButtonElement>(null)
  const [actionSlot, setActionSlot] = useState<HTMLDivElement | null>(null)
  const [headingPlace, setHeadingPlace] = useState<HTMLDivElement | null>(null)
  const [sectionPlace, setSectionPlace] = useState<HTMLDivElement | null>(null)
  const { places: topBar, ...viewerBar } = useViewerBarPlaces()
  const layoutRef = useRef<HTMLDivElement>(null)
  const sideFits = useSideViewerFits(layoutRef)
  // The saved placement is a preference; without room beside the content the viewer stacks on top regardless.
  const stacked = forcedPlacement === 'top' || placement === 'top' || !sideFits
  const viewerVisible = (isDesktop === true && viewerOnDesktop) || pane === 'device'

  const selectPane = (next: MobilePane) => {
    if (next === pane) return
    if (pane === 'device') deviceScroll.current = window.scrollY
    else sectionScroll.current[view] = window.scrollY
    restoreScroll.current = next === 'device' ? deviceScroll.current : (sectionScroll.current[view] ?? 0)
    setActivePane({ view, initialPane, pane: next })
  }

  const showScreen = () => {
    if (isDesktop) window.scrollTo({ top: 0 })
    else selectPane('device')
  }

  useBackLayer(pane === 'device', () => selectPane('section'), 'screen')

  useLayoutEffect(() => {
    if (restoreScroll.current === null) return
    window.scrollTo({ top: restoreScroll.current, behavior: 'instant' })
    restoreScroll.current = null
    const focusTarget = pane === 'device' ? exitButton : deviceButton
    focusTarget.current?.focus({ preventScroll: true })
  }, [pane])

  const viewerTitle =
    machine?.labels.viewerTitle ?? t(liveScreenAvailable ? 'layout.openLiveScreen' : 'layout.viewDeviceStatus')
  const workspaceLabel =
    machine?.labels.workspace ?? t(externalDevice ? 'layout.deviceWorkspaceView' : 'layout.appWorkspaceView')

  // Grid placement keeps the viewer in the same DOM position across layout changes.
  return (
    <div
      ref={layoutRef}
      data-mobile-pane={pane}
      data-stacked-viewer={stacked ? '' : undefined}
      className={cn(
        'app-device-layout grid w-full min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-x-6 gap-y-(--app-device-row-gap) [overflow-anchor:none] [reading-flow:grid-rows]',
        !stacked &&
          'lg:grid-cols-[minmax(0,1fr)_minmax(16rem,40%)] lg:grid-rows-[auto_minmax(0,1fr)] lg:[reading-flow:normal]',
        contained && pane === 'section' && 'max-lg:h-(--console-content-height) max-lg:grid-rows-[auto_minmax(0,1fr)]',
        contained && !stacked && 'lg:h-(--console-content-height)'
      )}
    >
      <PageBreadcrumbRow
        role='group'
        aria-label={workspaceLabel}
        className={cn(
          'col-start-1 row-start-1 mt-(--page-header-top-inset) px-(--page-inline-gutter) max-lg:gap-x-0',
          pane === 'device' && 'max-lg:hidden'
        )}
      >
        <div className='flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 lg:hidden'>
          <Breadcrumb className='min-w-0 flex-[1_1_7rem]'>
            <BreadcrumbList className='min-h-11 flex-nowrap gap-1.5'>
              <BreadcrumbItem className='shrink-0'>
                <PageHomeLink />
              </BreadcrumbItem>
              <BreadcrumbSeparator className='shrink-0' />
              <BreadcrumbItem
                aria-current='page'
                className='min-w-0 gap-2'
              >
                <div
                  aria-hidden='true'
                  className='flex shrink-0'
                >
                  {externalDevice && <ExternalDeviceArtwork />}
                  {machine?.icon}
                  {app && (
                    <AppIcon
                      appName={app.name}
                      icon={app.icon}
                      className='size-6 text-3xs'
                    />
                  )}
                  {!app && !externalDevice && !machine && <AppIconSkeleton className='size-6' />}
                </div>
                <div className='flex min-w-0 flex-col'>
                  <h1
                    className='min-w-0 truncate text-base/5 font-medium text-foreground'
                    title={name}
                  >
                    {loading && !name ? (
                      <Skeleton
                        as='span'
                        className='block h-4 w-20 max-w-full'
                      />
                    ) : (
                      name
                    )}
                  </h1>
                  {externalDevice && <span className='text-2xs/3 text-foreground-muted'>{externalDevice.status}</span>}
                  {app && (
                    <AppStatusIndicator
                      status={app.status}
                      statusKey={getAppStatusKey(app.status, app.lifecycleStage)}
                      label={statusLabel(app.status, app.lifecycleStage)}
                      variant='text'
                      className='text-2xs/3'
                    />
                  )}
                  <MachineRunMark
                    machine={deviceRef(externalDevice, app)}
                    className='text-2xs/3'
                  />
                  {machine?.status}
                  {!app && !externalDevice && !machine && <Skeleton className='h-3 w-10 max-w-full' />}
                </div>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <div
            ref={setActionSlot}
            className='flex min-w-0 max-w-full flex-wrap items-center gap-1.5 empty:hidden [&_button]:min-h-11 [&_button]:min-w-11'
          />
        </div>
        <div className='hidden min-w-0 flex-1 lg:flex'>
          <PageTrail
            page={page}
            resource={name}
          />
        </div>
        {machine?.refresh ? (
          <div className='flex min-h-(--page-header-control-size) shrink-0 items-center max-lg:ms-1.5'>
            {machine.refresh}
          </div>
        ) : null}
        {sideFits && !forcedPlacement ? (
          <div className='hidden min-h-(--page-header-control-size) shrink-0 items-center lg:flex'>
            <AppViewerPlacementButton
              placement={placement}
              onPlacementChange={setPlacement}
              disabled={loading}
            />
          </div>
        ) : null}
      </PageBreadcrumbRow>
      {pane === 'device' ? (
        <div className='col-start-1 row-start-1 h-(--mobile-device-header-height) min-w-0 px-(--page-inline-gutter) pt-(--page-header-top-inset) lg:hidden'>
          <PageBreadcrumbRow className='items-center'>
            <ViewerBar
              {...viewerBar}
              name={name ?? machine?.labels.screenTitle ?? t('layout.device')}
              back={
                <Button
                  ref={exitButton}
                  type='button'
                  variant='ghost'
                  size='icon-md'
                  className={pageBackButtonClassName}
                  aria-label={
                    machine
                      ? machine.labels.back
                      : t('layout.backTo', { view: t(`views.${view as AppResourceView | 'connection'}`) })
                  }
                  onClick={() => selectPane('section')}
                >
                  <IconChevronLeft aria-hidden />
                </Button>
              }
            />
          </PageBreadcrumbRow>
        </div>
      ) : null}
      <div
        className={cn(
          'col-start-1 row-start-2 min-w-0',
          pane === 'device' && 'max-lg:hidden',
          contained && 'max-lg:flex max-lg:min-h-0 max-lg:self-stretch max-lg:flex-col',
          stacked && viewerOnDesktop && 'lg:row-start-3',
          contained && (stacked ? 'lg:h-(--console-content-height) lg:min-h-0' : 'lg:h-full lg:min-h-0')
        )}
      >
        <MobileDeviceActionSlot.Provider value={isDesktop === false ? actionSlot : null}>
          <PageBarPlacesContext value={isDesktop === false ? { heading: headingPlace, section: sectionPlace } : null}>
            <ShowMachineScreen value={showScreen}>{children}</ShowMachineScreen>
          </PageBarPlacesContext>
        </MobileDeviceActionSlot.Provider>
      </div>
      <aside
        id={`${panelId}-device`}
        aria-label={machine ? machine.labels.screen : t('layout.androidDevice')}
        className={cn(
          'app-device-pane col-start-1 row-start-3 flex min-w-0 items-start justify-center px-4',
          pane === 'section' && 'max-lg:hidden',
          !viewerOnDesktop && 'lg:hidden',
          stacked ? 'lg:row-start-2' : 'lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-4 lg:pr-6'
        )}
        data-viewer-placement={stacked ? 'top' : undefined}
        data-fills={machine ? '' : undefined}
      >
        <ViewerTopBar value={isDesktop === false ? topBar : null}>
          <DisplayViewerVisibility.Provider value={viewerVisible}>{viewer}</DisplayViewerVisibility.Provider>
        </ViewerTopBar>
      </aside>
      {pane === 'section' ? (
        <PageActionBar page={page}>
          <PageBarButton
            ref={deviceButton}
            icon={machine ? IconDeviceDesktop : IconDeviceMobile}
            label={machine ? machine.labels.viewer : t('layout.device')}
            title={viewerTitle}
            aria-controls={`${panelId}-device`}
            disabled={loading}
            onClick={() => selectPane('device')}
          />
          <PageBarSlot ref={setHeadingPlace} />
          <PageBarSlot ref={setSectionPlace} />
        </PageActionBar>
      ) : null}
    </div>
  )
}

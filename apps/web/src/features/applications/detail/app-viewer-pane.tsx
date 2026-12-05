'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { getRedroidDisplayDimensionsFromArgs } from '@rebroid/android-application-core/redroid-runtime'
import { IconShieldLock } from '@tabler/icons-react'
import { Visible } from '@/components/ui/visible'
import { useRuntimePowerActionContext } from '@/features/applications/viewer/actions/app-viewer-power-action/runtime-power-action-context'
import { DisplayViewerEmbed } from '@/features/applications/viewer/display/display-viewer-embed'
import { AppViewer } from '@/features/applications/viewer/player/android-viewer'
import { cn } from '@/lib/utils'
import { hasPermission } from '@/shared/permissions/permissions'
import { StateView } from '@/shared/ui/state-view'
import { AppViewerStreamingSettings } from './app-viewer-streaming-settings'
import { useApplicationViewerApp } from './application-viewer-context'
import { createViewerStreamMetrics } from './viewer-stream-metrics'
import type { ObservedStreamIssue } from './viewer-stream-issue'
import type { ViewerOrientation } from '@/features/applications/viewer/player/android-viewer'

export const AppViewerPane = ({ placement = 'side' }: { placement?: 'side' | 'top' }) => {
  const {
    app,
    canAttach,
    canCaptureScreenshot,
    canControlViewer,
    canStartCurrentApp,
    isForeignOwnedApp,
    permissions,
    recordStartupFirstFrame,
    setViewerSettings,
    viewerSettingsHydrated,
    viewerSettings
  } = useApplicationViewerApp()
  const [streamMetrics] = useState(createViewerStreamMetrics)
  const [orientation, setOrientation] = useState<ViewerOrientation>(() => {
    const display = getRedroidDisplayDimensionsFromArgs(app.containerArgs)
    return display.width >= display.height ? 'landscape' : 'portrait'
  })
  const [streamIssue, setStreamIssue] = useState<ObservedStreamIssue & { appId: string; runtimeId: string | null }>()
  const currentIssue =
    streamIssue?.appId === app.id && streamIssue.runtimeId === app.containerId ? streamIssue : undefined
  const { onPrimaryAction, isRunningAction, isBusy } = useRuntimePowerActionContext()
  const runtimeAvailable = app.status === 'running'
  const useDisplayWorkspace = canAttach && runtimeAvailable
  const canCopyApp = isForeignOwnedApp && hasPermission(permissions, 'applications:create')

  useEffect(() => streamMetrics.clear(), [app.containerId, app.id, streamMetrics])

  useEffect(() => {
    const display = getRedroidDisplayDimensionsFromArgs(app.containerArgs)
    setOrientation(display.width >= display.height ? 'landscape' : 'portrait')
  }, [app.containerArgs, app.id])

  return (
    <AppViewerPaneLayout
      placement={placement}
      workspace={useDisplayWorkspace}
    >
      <div className='relative flex w-full min-h-0 items-center justify-center'>
        <Visible when={canAttach && runtimeAvailable}>
          <DisplayViewerEmbed
            key={app.id}
            app={app}
            viewerSettings={viewerSettings}
            viewerSettingsHydrated={viewerSettingsHydrated}
            streamingSettings={
              <AppViewerStreamingSettings
                streamIssue={currentIssue}
                streamMetrics={streamMetrics}
              />
            }
            canClipboard={!isForeignOwnedApp && hasPermission(permissions, 'applications:sync-clipboard')}
            canControlViewer={canControlViewer}
            canCaptureScreenshot={canCaptureScreenshot}
            onViewerSettingsChange={setViewerSettings}
            onFirstFrame={recordStartupFirstFrame}
            onStreamIssue={(surfaceId, status) =>
              setStreamIssue({ appId: app.id, runtimeId: app.containerId, surfaceId, status, observedAt: Date.now() })
            }
            onStreamMetrics={(surface, metrics) =>
              streamMetrics.record(surface.id, { sessionId: surface.sessionId, runtimeId: app.containerId, metrics })
            }
          />
        </Visible>
        <Visible when={!useDisplayWorkspace}>
          <AppViewer
            app={app}
            fullscreen={false}
            orientation={orientation}
            chrome={<AppViewerStreamingSettings streamMetrics={streamMetrics} />}
            viewerSettings={viewerSettings}
            unavailableContent={
              canAttach ? undefined : (
                <StateView
                  kind='unavailable'
                  scope='grid'
                  title='Live display is private'
                  description={
                    canCopyApp
                      ? 'Use Copy to my apps to create a separate app with its own live display.'
                      : 'Only the app owner can open this live display.'
                  }
                  icon={<IconShieldLock />}
                  className='px-3 py-2'
                />
              )
            }
            canStart={canAttach && canStartCurrentApp}
            isStarting={isRunningAction || isBusy}
            onStart={onPrimaryAction}
          />
        </Visible>
      </div>
    </AppViewerPaneLayout>
  )
}

export const AppViewerPaneLayout = ({
  placement = 'side',
  workspace = false,
  children
}: {
  placement?: 'side' | 'top'
  workspace?: boolean
  children: ReactNode
}) => (
  <div
    className={cn(
      'flex w-full flex-col items-center justify-start gap-3 max-sm:max-w-full',
      {
        'max-w-none lg:sticky lg:top-10 lg:min-w-0 lg:flex-1 lg:self-stretch lg:pr-4 lg:pt-6':
          placement === 'side' && workspace,
        'max-w-[min(100%,42rem)] lg:sticky lg:top-10 lg:self-start lg:pr-4 lg:pt-6': placement === 'side' && !workspace,
        'max-w-none': placement === 'top'
      },
      'max-sm:px-1'
    )}
  >
    {children}
  </div>
)

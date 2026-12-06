import { IconAlertTriangle, IconLoader2 } from '@tabler/icons-react'
import { ViewerPlaceholderScreen } from '@/features/applications/viewer/player/viewer-placeholder-screen'
import { StateIllustration } from '@/shared/ui/state-illustration'
import { StateViewActionButton, type StateViewAction } from '@/shared/ui/state-view'
import type { ViewerStreamStatus } from '@rebroid/android-application-core/viewer-stream'

export const ViewerStreamOverlay = ({
  status,
  retryError,
  retryAction
}: {
  status?: ViewerStreamStatus
  retryError?: string | null
  retryAction: StateViewAction
}) => {
  if (!status?.blocking) return null
  const reconnecting = status.code === 'reconnecting'
  let description = 'The connection to the device screen was interrupted.'
  if (reconnecting) description = 'The live display will resume when the connection returns.'
  else if (status.message?.includes('h264_profile_incompatible')) {
    description =
      'The device and browser could not agree on an H.264 profile. Choose WebSocket in Streaming settings to view the screen.'
  }
  return (
    <div className='absolute inset-0 bg-black'>
      <ViewerPlaceholderScreen
        role={reconnecting ? 'status' : 'alert'}
        artwork={
          <StateIllustration
            kind={reconnecting ? 'external-devices' : 'error'}
            size='panel'
          />
        }
        placeholder={{
          title: reconnecting ? 'Reconnecting…' : 'Live display paused',
          description,
          Icon: reconnecting ? IconLoader2 : IconAlertTriangle,
          toneClassName: reconnecting ? 'text-primary' : 'text-warning',
          showSpinner: reconnecting,
          showProgress: false
        }}
        actions={
          !reconnecting && (
            <>
              {retryError && <p className='text-sm text-foreground-muted'>{retryError}</p>}
              <StateViewActionButton action={retryAction} />
            </>
          )
        }
      />
    </div>
  )
}

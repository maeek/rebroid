import { IconAlertTriangle, IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ViewerPlaceholderScreen } from '@/features/applications/viewer/player/viewer-placeholder-screen'
import { StateIllustration } from '@/shared/ui/state-illustration'
import { StateViewActionButton, type StateViewAction } from '@/shared/ui/state-view'
import type { ViewerStreamStatus } from '@rebroid/core/android/viewer-stream'

export const ViewerStreamOverlay = ({
  status,
  retryError,
  retryAction
}: {
  status?: ViewerStreamStatus
  retryError?: string | null
  retryAction: StateViewAction
}) => {
  const t = useTranslations('viewer.surface.overlay')
  if (!status?.blocking) return null
  const reconnecting = status.code === 'reconnecting'
  let description = t('interrupted')
  if (reconnecting) description = t('willResume')
  else if (status.message?.includes('h264_profile_incompatible')) description = t('h264Incompatible')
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
          title: reconnecting ? t('reconnecting') : t('paused'),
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

'use client'

import type { ReactNode } from 'react'
import {
  IconAlertTriangle,
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconExternalLink,
  IconInfoCircle,
  IconLoader2,
  IconX
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { ViewerActionBar } from '@/features/applications/viewer/components/viewer-action-bar'
import { IconActionButton } from '@/features/applications/viewer/display/display-viewer-shell/surface/icon-action-button'
import { cn } from '@/lib/utils'
import { DisplayFitButton } from './display-fit-button'
import type { DisplayFit } from '../hooks/use-display-fit'
import type { DisplayViewerSurface } from '@/features/applications/viewer/display/display-viewer-surfaces'
import type { ViewerStreamStatus } from '@rebroid/core/android/viewer-stream'

const streamStatusKey = (status: ViewerStreamStatus) => {
  if (status.code === 'audio-disabled') return 'audioDisabled'
  if (status.code === 'transport-fallback') return 'websocketFallback'
  if (status.code === 'profile-shared') return 'sharedStream'
  if (status.code === 'reconnecting') return 'reconnecting'
  if (status.code === 'video-stalled') return 'recovering'
  return 'issue'
}

const streamStatusDetailKey = (status: ViewerStreamStatus) => {
  if (status.code === 'transport-fallback') return 'websocketFallbackDescription'
  if (status.code === 'profile-shared') return 'sharedStreamDescription'
  return null
}

export const StreamStatusIndicator = ({ status }: { status: ViewerStreamStatus }) => {
  const t = useTranslations('viewer.surface.streamStatus')
  const isInfo = status.severity === 'info'
  const detailKey = streamStatusDetailKey(status)
  const Icon = isInfo ? IconInfoCircle : IconAlertTriangle

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role='status'
          className={cn(
            'flex h-5 min-w-0 items-center gap-1 rounded-full border px-1.5 text-2xs font-medium leading-none',
            isInfo ? 'border-primary/30 bg-primary/10 text-primary' : 'border-warning/40 bg-warning/10 text-warning'
          )}
        >
          <Icon className='size-3 shrink-0' />
          <span className='max-w-28 truncate'>{t(streamStatusKey(status))}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{detailKey ? t(detailKey) : status.message}</TooltipContent>
    </Tooltip>
  )
}

export const SurfaceChrome = ({
  showName,
  actions,
  fit,
  isClosing,
  isFullscreen,
  streamStatus,
  surface,
  onClose,
  onOpenPopout,
  onToggleFullscreen
}: {
  showName: boolean
  actions?: ReactNode
  fit?: DisplayFit
  isClosing: boolean
  isFullscreen: boolean
  streamStatus?: ViewerStreamStatus
  surface: DisplayViewerSurface
  onClose: () => void
  onOpenPopout: () => void
  onToggleFullscreen: () => void
}) => {
  const t = useTranslations('viewer.surface')
  return (
    <ViewerActionBar className='justify-between'>
      <div className='flex min-w-0 items-center gap-1.5 overflow-hidden'>
        {showName ? <span className='max-w-32 truncate text-xs font-medium'>{surface.name}</span> : null}
        <Visible when={Boolean(streamStatus)}>
          {streamStatus ? <StreamStatusIndicator status={streamStatus} /> : null}
        </Visible>
      </div>
      <div className='flex shrink-0 items-center gap-1'>
        {actions}
        {fit ? <DisplayFitButton fit={fit} /> : null}
        <IconActionButton
          label={isFullscreen ? t('exitFullscreen') : t('enterFullscreen')}
          onClick={onToggleFullscreen}
        >
          {isFullscreen ? <IconArrowsMinimize className='size-3.5' /> : <IconArrowsMaximize className='size-3.5' />}
        </IconActionButton>
        <IconActionButton
          label={t('openPopout')}
          onClick={onOpenPopout}
        >
          <IconExternalLink className='size-3.5' />
        </IconActionButton>
        <Visible when={surface.kind === 'virtual'}>
          <IconActionButton
            label={t('closeVirtual')}
            disabled={isClosing}
            onClick={onClose}
          >
            {isClosing ? <IconLoader2 className='size-3.5 animate-spin' /> : <IconX className='size-3.5' />}
          </IconActionButton>
        </Visible>
      </div>
    </ViewerActionBar>
  )
}

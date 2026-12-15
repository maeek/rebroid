'use client'

import { useTranslations } from 'next-intl'
import {
  displayControls,
  IconCommandGroup,
  navigationControls,
  renderControlIcon,
  volumeControls
} from '@/features/applications/viewer/display/viewer-control-bar/commands/command-groups'
import { useViewerControlSender } from '@/features/applications/viewer/display/viewer-control-bar/commands/use-viewer-control-sender'
import { AndroidPanelsMenu } from '@/features/applications/viewer/display/viewer-control-bar/controls/control-buttons'

type ControlSender = ReturnType<typeof useViewerControlSender>

export const MiniPlayerToolbar = ({
  appId,
  surfaceId,
  disabled,
  frameKey
}: {
  appId: string
  surfaceId: string
  disabled: boolean
  frameKey: string
}) => (
  <MiniPlayerControls
    {...useViewerControlSender({
      appId,
      surfaceId,
      frameKey,
      baseControlsDisabled: disabled
    })}
  />
)

/** The mini player's Android controls, for any device that can take the viewer's control commands. */
export const MiniPlayerControls = ({ commandDisabled, isCommandPending, sendControl }: ControlSender) => {
  const t = useTranslations('viewer.miniPlayer')
  const controlIcon = (command: Parameters<typeof sendControl>[0], icon: React.ReactNode) =>
    renderControlIcon(isCommandPending(command), icon)
  return (
    <div
      role='group'
      aria-label={t('toolbar')}
      className='flex flex-col items-center gap-1'
    >
      <IconCommandGroup
        className='flex flex-col items-center rounded-control bg-control p-0.5'
        controls={navigationControls}
        commandDisabled={commandDisabled}
        isCommandPending={isCommandPending}
        controlIcon={controlIcon}
        sendControl={sendControl}
      />
      <IconCommandGroup
        className='flex flex-col items-center rounded-control bg-control p-0.5'
        controls={volumeControls}
        commandDisabled={commandDisabled}
        isCommandPending={isCommandPending}
        controlIcon={controlIcon}
        sendControl={sendControl}
      />
      <IconCommandGroup
        className='flex flex-col items-center rounded-control bg-control p-0.5'
        controls={displayControls}
        commandDisabled={commandDisabled}
        isCommandPending={isCommandPending}
        controlIcon={controlIcon}
        sendControl={sendControl}
      />
      <AndroidPanelsMenu
        commandDisabled={commandDisabled}
        isCommandPending={isCommandPending}
        sendControl={sendControl}
      />
    </div>
  )
}

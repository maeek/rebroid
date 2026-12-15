'use client'

import { useTranslations } from 'next-intl'
import { Visible } from '@/components/ui/visible'
import {
  displayControls,
  IconCommandGroup,
  navigationControls,
  volumeControls
} from '@/features/applications/viewer/display/viewer-control-bar/commands/command-groups'
import {
  AndroidPanelsMenu,
  CaptureScreenshotButton,
  KeyboardCaptureButton
} from '@/features/applications/viewer/display/viewer-control-bar/controls/control-buttons'
import { useViewerControlContext } from '@/features/applications/viewer/display/viewer-control-bar/viewer-control-context'

const standardControlButtonClassName = 'size-8'
const standardControlGroupClassName = 'flex flex-col items-center rounded-control bg-surface-band'

export const StandardViewerControls = () => {
  const {
    canCaptureScreenshot,
    canControl,
    controlsDisabled,
    commandDisabled,
    isCommandPending,
    controlIcon,
    isCapturing,
    keyboardCaptureEnabled,
    runtimeAvailable,
    sendControl,
    onCaptureScreenshot,
    onToggleKeyboardCapture
  } = useViewerControlContext()
  const t = useTranslations('viewer.controls')

  return (
    <div
      role='group'
      aria-label={t('deviceControls')}
      className='flex w-full flex-col items-center gap-1.5'
    >
      <IconCommandGroup
        buttonClassName={standardControlButtonClassName}
        className={standardControlGroupClassName}
        controls={navigationControls}
        commandDisabled={commandDisabled}
        isCommandPending={isCommandPending}
        controlIcon={controlIcon}
        sendControl={sendControl}
      />
      <IconCommandGroup
        buttonClassName={standardControlButtonClassName}
        className={standardControlGroupClassName}
        controls={volumeControls}
        commandDisabled={commandDisabled}
        isCommandPending={isCommandPending}
        controlIcon={controlIcon}
        sendControl={sendControl}
      />
      <IconCommandGroup
        buttonClassName={standardControlButtonClassName}
        buttonVariant='secondary'
        className='contents'
        controls={displayControls}
        commandDisabled={commandDisabled}
        isCommandPending={isCommandPending}
        controlIcon={controlIcon}
        sendControl={sendControl}
      />
      <KeyboardCaptureButton
        className={standardControlButtonClassName}
        controlsDisabled={controlsDisabled}
        keyboardCaptureEnabled={keyboardCaptureEnabled}
        onToggleKeyboardCapture={onToggleKeyboardCapture}
      />
      <AndroidPanelsMenu
        buttonClassName={standardControlButtonClassName}
        commandDisabled={commandDisabled}
        isCommandPending={isCommandPending}
        sendControl={sendControl}
      />
      <Visible when={runtimeAvailable && canCaptureScreenshot}>
        <CaptureScreenshotButton
          className={standardControlButtonClassName}
          isCapturing={isCapturing}
          onCaptureScreenshot={onCaptureScreenshot}
        />
      </Visible>
      <Visible when={!canControl && runtimeAvailable}>
        <span className='sr-only'>{t('disabledByPermissions')}</span>
      </Visible>
    </div>
  )
}

'use client'

import {
  displayControls,
  IconCommandGroup,
  navigationControls,
  panelControls,
  volumeControls
} from '@/features/applications/viewer/display/viewer-control-bar/commands/command-groups'
import {
  CaptureScreenshotButton,
  KeyboardCaptureButton,
  PopoutButton
} from '@/features/applications/viewer/display/viewer-control-bar/controls/control-buttons'
import { useViewerControlContext } from '@/features/applications/viewer/display/viewer-control-bar/viewer-control-context'

export const FloatingPrimaryControls = ({ buttonClassName }: { buttonClassName: string }) => {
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
    onOpenPopout,
    onToggleKeyboardCapture
  } = useViewerControlContext()

  return (
    <div className='scrollbar-none flex min-h-0 flex-col gap-1 overflow-y-auto transform-gpu overscroll-contain border-t border-surface-border/60 p-1'>
      {runtimeAvailable && canControl && (
        <>
          {[navigationControls, volumeControls, [...displayControls, ...panelControls]].map(group => (
            <IconCommandGroup
              key={group[0].command}
              buttonClassName={buttonClassName}
              className='flex justify-evenly rounded-control bg-surface-band'
              controls={group}
              commandDisabled={commandDisabled}
              isCommandPending={isCommandPending}
              controlIcon={controlIcon}
              sendControl={sendControl}
            />
          ))}
        </>
      )}
      <div className='flex justify-evenly'>
        {runtimeAvailable && canControl && (
          <KeyboardCaptureButton
            className={buttonClassName}
            controlsDisabled={controlsDisabled}
            keyboardCaptureEnabled={keyboardCaptureEnabled}
            onToggleKeyboardCapture={onToggleKeyboardCapture}
          />
        )}
        {runtimeAvailable && canCaptureScreenshot && (
          <CaptureScreenshotButton
            className={buttonClassName}
            isCapturing={isCapturing}
            onCaptureScreenshot={onCaptureScreenshot}
          />
        )}
        <PopoutButton
          className={buttonClassName}
          onOpenPopout={onOpenPopout}
        />
      </div>
    </div>
  )
}

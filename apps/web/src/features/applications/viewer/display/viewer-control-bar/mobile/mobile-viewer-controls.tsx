'use client'

import { useState, type ReactNode } from 'react'
import {
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconDots,
  IconExternalLink,
  IconKeyboard,
  IconScreenshot,
  IconX
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'
import { MutationButton } from '@/components/ui/mutation-button'
import {
  displayControls,
  IconCommandGroup,
  navigationControls,
  panelControls,
  volumeControls
} from '../commands/command-groups'
import { IconButtonTooltip } from '../controls/icon-button-tooltip'
import { useViewerControlContext } from '../viewer-control-context'
import { MobileViewerActionRows, mobileViewerActionRowClassName } from './mobile-viewer-action-rows'

export const MobileViewerControls = ({
  controlsEnabled,
  actions,
  clipboard,
  onFullscreen
}: {
  controlsEnabled: boolean
  actions?: ReactNode
  clipboard?: ReactNode
  onFullscreen?: () => boolean
}) => {
  const t = useTranslations('viewer.controls')
  const tSurface = useTranslations('viewer.surface')
  const { canControl, commandDisabled, isCommandPending, controlIcon, fullscreen, onToggleFullscreen, sendControl } =
    useViewerControlContext()

  return (
    <div
      role='group'
      aria-label={t('deviceControls')}
      className='mx-auto mb-2 flex min-h-11 shrink-0 items-center gap-1 rounded-control bg-surface-editor px-1'
    >
      {controlsEnabled && canControl ? (
        <IconCommandGroup
          className='flex items-center gap-1'
          buttonClassName='size-11'
          controls={navigationControls}
          commandDisabled={commandDisabled}
          isCommandPending={isCommandPending}
          controlIcon={controlIcon}
          sendControl={sendControl}
        />
      ) : null}
      {clipboard}
      <IconButtonTooltip label={fullscreen ? tSurface('exitFullscreen') : tSurface('enterFullscreen')}>
        <Button
          type='button'
          size='icon-md'
          variant='ghost'
          className='size-11'
          aria-label={fullscreen ? tSurface('exitFullscreen') : tSurface('enterFullscreen')}
          onClick={() => {
            if (!onFullscreen?.()) onToggleFullscreen?.()
          }}
        >
          {fullscreen ? <IconArrowsMinimize aria-hidden /> : <IconArrowsMaximize aria-hidden />}
        </Button>
      </IconButtonTooltip>
      <MobileControlDrawer controlsEnabled={controlsEnabled}>{actions}</MobileControlDrawer>
    </div>
  )
}

const MobileControlDrawer = ({ controlsEnabled, children }: { controlsEnabled: boolean; children: ReactNode }) => {
  const t = useTranslations('viewer.controls')
  const tSurface = useTranslations('viewer.surface')
  const [open, setOpen] = useState(false)
  const {
    canCaptureScreenshot,
    canControl,
    controlsDisabled,
    commandDisabled,
    isCommandPending,
    controlIcon,
    isCapturing,
    keyboardCaptureEnabled,
    onCaptureScreenshot,
    onOpenPopout,
    onToggleKeyboardCapture,
    sendControl
  } = useViewerControlContext()

  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
    >
      <DrawerTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-md'
          className='size-11'
          aria-label={t('moreDeviceControls')}
        >
          <IconDots aria-hidden />
        </Button>
      </DrawerTrigger>
      <DrawerContent className='max-h-[85svh]'>
        <div className='flex shrink-0 items-center justify-between gap-2 px-4'>
          <DrawerTitle>{t('deviceControls')}</DrawerTitle>
          <DrawerDescription className='sr-only'>{t('drawerDescription')}</DrawerDescription>
          <Button
            type='button'
            variant='ghost'
            size='icon-md'
            className='size-11'
            aria-label={t('closeDeviceControls')}
            onClick={() => setOpen(false)}
          >
            <IconX aria-hidden />
          </Button>
        </div>
        <div className='min-h-0 overflow-y-auto transform-gpu overscroll-contain px-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]'>
          {controlsEnabled && canControl ? (
            <>
              {[...volumeControls, ...displayControls, ...panelControls].map(control => (
                <Button
                  key={control.command}
                  type='button'
                  variant='ghost'
                  className={mobileViewerActionRowClassName}
                  disabled={commandDisabled(control.command)}
                  aria-busy={isCommandPending(control.command) || undefined}
                  onClick={() => sendControl(control.command)}
                >
                  {controlIcon(control.command, control.icon)}
                  {t(`commands.${control.command}`)}
                </Button>
              ))}
              <Button
                type='button'
                variant='ghost'
                className={mobileViewerActionRowClassName}
                disabled={controlsDisabled}
                aria-pressed={keyboardCaptureEnabled}
                onClick={onToggleKeyboardCapture}
              >
                <IconKeyboard aria-hidden />
                {t('keyboardCapture')}
              </Button>
            </>
          ) : null}
          {controlsEnabled && canCaptureScreenshot ? (
            <MutationButton
              type='button'
              variant='ghost'
              className={mobileViewerActionRowClassName}
              animate={false}
              pending={isCapturing}
              pendingLabel={t('capturingScreenshot')}
              onClick={onCaptureScreenshot}
            >
              <IconScreenshot aria-hidden />
              {t('captureScreenshot')}
            </MutationButton>
          ) : null}
          <MobileViewerActionRows.Provider value>{children}</MobileViewerActionRows.Provider>
          {onOpenPopout ? (
            <Button
              type='button'
              variant='ghost'
              className={mobileViewerActionRowClassName}
              onClick={onOpenPopout}
            >
              <IconExternalLink aria-hidden />
              {tSurface('openPopout')}
            </Button>
          ) : null}
        </div>
      </DrawerContent>
    </Drawer>
  )
}

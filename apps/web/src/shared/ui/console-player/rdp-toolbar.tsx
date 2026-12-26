'use client'

import { useEffect, useState, type ComponentProps } from 'react'
import {
  IconAdjustments,
  IconBrandWindows,
  IconClipboardText,
  IconKeyboard,
  IconVolume,
  IconVolumeOff
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { KbdGroup } from '@/components/ui/kbd'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { ConsoleScalingField } from './console-scaling-field'
import { useConsoleTexts } from './console-texts'
import { ConsoleToolbarFrame, IconAction, type ConsoleToolbarFrameProps } from './console-toolbar-frame'
import { ConsoleToolbarPanel } from './console-toolbar-panel'
import { clipboardFollows } from './rdp-browser'
import { RdpFilesTool } from './rdp-files-tool'
import type { ConsoleScalingMode } from './console-session'

/** What gives the keyboard back from the guest, as in Microsoft's own client. `rdp-screen` listens for it. */
const leaveKeys = ['Ctrl', 'Alt', 'Home'] as const

/** Whether the browser needs a click to send its clipboard. Until it answers, it does not. */
const useClipboardNeedsClick = () => {
  const [needsClick, setNeedsClick] = useState(false)
  useEffect(() => {
    let live = true
    void clipboardFollows().then(follows => {
      if (live) setNeedsClick(!follows)
    })
    return () => {
      live = false
    }
  }, [])
  return needsClick
}

/** The controls of Remote Desktop. Its guest takes every key, so the bar also says how to get out of it. */
export const RdpToolbar = ({
  sound,
  onSound,
  scaling,
  onScaling,
  resizeDisabled,
  onCtrlAltDel,
  onWindowsKey,
  onSendClipboard,
  files,
  ...frame
}: ConsoleToolbarFrameProps & {
  sound: boolean
  onSound: (on: boolean) => void
  scaling: ConsoleScalingMode
  onScaling: (mode: ConsoleScalingMode) => void
  /** Resize guest is unavailable: an automation holds the resolution. */
  resizeDisabled: boolean
  onCtrlAltDel: () => void
  onWindowsKey: () => void
  onSendClipboard: () => void
  /** What was copied in the guest, and how files get there. `session` tells one connection from the next. */
  files: Pick<ComponentProps<typeof RdpFilesTool>, 'copied' | 'onOffer'> & { session: string }
}) => {
  const t = useTranslations('virtualMachines.console.remote.toolbar')
  const texts = useConsoleTexts()
  const desktop = useDesktopViewport() === true
  const clipboardNeedsClick = useClipboardNeedsClick()
  const [scalingOpen, setScalingOpen] = useState(false)
  const { connected, fullscreen } = frame
  const named = desktop && !fullscreen
  const leaveHint = (
    <>
      <KbdGroup keys={leaveKeys} />
      {t('leave')}
    </>
  )

  return (
    <ConsoleToolbarFrame
      {...frame}
      input={
        <>
          {named ? (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              disabled={!connected}
              onClick={onCtrlAltDel}
            >
              {t('ctrlAltDel')}
            </Button>
          ) : (
            <IconAction
              label={t('ctrlAltDel')}
              disabled={!connected}
              onClick={onCtrlAltDel}
            >
              <IconKeyboard />
            </IconAction>
          )}
          <IconAction
            label={t('windowsKey')}
            disabled={!connected}
            onClick={onWindowsKey}
          >
            <IconBrandWindows />
          </IconAction>
          {clipboardNeedsClick ? (
            <IconAction
              label={texts.sendClipboard ?? t('sendClipboard')}
              disabled={!connected}
              onClick={onSendClipboard}
            >
              <IconClipboardText />
            </IconAction>
          ) : null}
          <RdpFilesTool
            key={files.session}
            copied={files.copied}
            onOffer={files.onOffer}
            connected={connected}
            named={named}
            align={fullscreen ? 'center' : 'start'}
          />
        </>
      }
      view={
        <>
          <span className='hidden shrink-0 items-center gap-2 px-1 text-xs text-foreground-muted xl:flex'>
            {leaveHint}
          </span>
          <IconAction
            label={t('sound')}
            pressed={sound}
            onClick={() => onSound(!sound)}
          >
            {sound ? <IconVolume /> : <IconVolumeOff />}
          </IconAction>
          <ConsoleToolbarPanel
            open={scalingOpen}
            onOpenChange={setScalingOpen}
            label={t('scaling')}
            icon={<IconAdjustments />}
            align={fullscreen ? 'center' : 'end'}
          >
            <ConsoleScalingField
              scaling={scaling}
              onScaling={onScaling}
              resizeDisabled={resizeDisabled}
            />
            {desktop ? (
              <p className='mt-4 flex items-center gap-2 border-t border-surface-border/60 pt-3 text-xs text-foreground-muted'>
                {leaveHint}
              </p>
            ) : null}
          </ConsoleToolbarPanel>
        </>
      }
    />
  )
}

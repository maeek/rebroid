'use client'

import { useEffect, useState } from 'react'
import {
  IconAdjustments,
  IconBrandWindows,
  IconClipboard,
  IconClipboardText,
  IconCommand,
  IconKeyboard,
  IconLoader2,
  IconVolume,
  IconVolumeOff
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { KbdGroup } from '@/components/ui/kbd'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { PanelSection } from './console-panel'
import { ConsoleScalingField } from './console-scaling-field'
import { useConsoleTexts } from './console-texts'
import { ConsoleToolbarFrame, type ConsoleToolbarFrameProps } from './console-toolbar-frame'
import { clipboardFollows } from './rdp-browser'
import { RdpFilesPanel, useRdpFiles } from './rdp-files'
import type { ConsoleScalingMode } from './console-session'
import type { ConsoleTool } from './console-tool'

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

/**
 * The controls of Remote Desktop. Its guest takes every key, so the bar also says how to get out of it. Give it a `key`
 * of the session, which the files on its clipboard belong to.
 */
export const RdpToolbar = ({
  sound,
  onSound,
  scaling,
  onScaling,
  resizeDisabled,
  onCtrlAltDel,
  onWindowsKey,
  onSendClipboard,
  onKeyboard,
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
  /** Brings up the keyboard of a phone. */
  onKeyboard: () => void
  /** What was copied in the guest, and how files get there. */
  files: Parameters<typeof useRdpFiles>[0]
}) => {
  const t = useTranslations('virtualMachines.console.remote.toolbar')
  const texts = useConsoleTexts()
  const clipboardNeedsClick = useClipboardNeedsClick()
  const { connected } = frame
  const rdpFiles = useRdpFiles(files)
  const desktop = useDesktopViewport() === true

  const keyboard: ConsoleTool = {
    id: 'keyboard',
    label: t('keyboard'),
    icon: <IconKeyboard />,
    quick: true,
    disabled: !connected,
    onSelect: onKeyboard
  }
  const actions: ConsoleTool[] = [
    ...(desktop ? [] : [keyboard]),
    {
      id: 'ctrl-alt-del',
      label: t('ctrlAltDel'),
      icon: <IconCommand />,
      named: true,
      disabled: !connected,
      onSelect: onCtrlAltDel
    },
    {
      id: 'windows-key',
      label: t('windowsKey'),
      icon: <IconBrandWindows />,
      disabled: !connected,
      onSelect: onWindowsKey
    }
  ]
  const tools: ConsoleTool[] = [
    {
      id: 'clipboard',
      label: t('clipboard'),
      icon: rdpFiles.busy ? <IconLoader2 className='motion-safe:animate-spin' /> : <IconClipboard />,
      named: true,
      quick: true,
      disabled: !connected,
      panel: close => (
        <div className='grid gap-6'>
          <PanelSection
            title={t('text')}
            description={t(clipboardNeedsClick ? 'textOnClick' : 'textFollows')}
          >
            {clipboardNeedsClick ? (
              <Button
                type='button'
                variant='secondary'
                className='mt-1 justify-self-start'
                onClick={() => {
                  close()
                  onSendClipboard()
                }}
              >
                <IconClipboardText aria-hidden />
                {texts.sendClipboard ?? t('sendClipboard')}
              </Button>
            ) : null}
          </PanelSection>
          <RdpFilesPanel
            files={rdpFiles}
            onOffered={close}
          />
        </div>
      )
    },
    {
      id: 'sound',
      label: t('sound'),
      icon: sound ? <IconVolume /> : <IconVolumeOff />,
      pressed: sound,
      onSelect: () => onSound(!sound)
    },
    {
      id: 'picture',
      label: t('scaling'),
      icon: <IconAdjustments />,
      panel: () => (
        <ConsoleScalingField
          scaling={scaling}
          onScaling={onScaling}
          resizeDisabled={resizeDisabled}
        />
      )
    }
  ]

  return (
    <ConsoleToolbarFrame
      {...frame}
      actions={actions}
      tools={tools}
      hint={
        <span className='hidden shrink-0 items-center gap-2 px-1 text-xs text-foreground-muted xl:flex'>
          <KbdGroup keys={leaveKeys} />
          {t('leave')}
        </span>
      }
    />
  )
}

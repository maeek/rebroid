'use client'

import type { ReactNode } from 'react'
import {
  IconAdjustments,
  IconClipboard,
  IconCommand,
  IconKeyboard,
  IconVolume,
  IconVolumeOff
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { ConsoleClipboardPanel, type ConsoleClipboardInfo } from './console-clipboard-panel'
import { ConsoleSendKeysPanel } from './console-send-keys-panel'
import { ConsoleStreamingPanel, type ConsoleReading } from './console-streaming-panel'
import { ConsoleToolbarFrame, type ConsoleToolbarFrameProps } from './console-toolbar-frame'
import type { ConsoleChord } from './console-keys'
import type { ConsoleQuality } from './console-quality'
import type { ConsoleScalingMode } from './console-session'
import type { ConsoleTool } from './console-tool'

type ConsoleToolbarProps = ConsoleToolbarFrameProps & {
  /** The viewer may send no keyboard or pointer input, by permission or because an automation blocks it. */
  viewOnly: boolean
  control: boolean
  clipboardCapability: boolean
  clipboardInfo: ConsoleClipboardInfo
  clipboardReceived: string | null
  clipboardSync: boolean
  quality: ConsoleQuality
  scaling: ConsoleScalingMode
  /** Resize guest is unavailable: no control, or an automation holds the resolution. */
  resizeDisabled: boolean
  onSendChord: (chord: ConsoleChord) => void
  onSendClipboard: (text: string) => void
  onClipboardSync: (on: boolean) => void
  /** Reads the clipboard's state again while its panel is open. */
  onRefreshClipboard?: () => Promise<unknown>
  onQuality: (quality: ConsoleQuality) => void
  onScaling: (mode: ConsoleScalingMode) => void
  onReading: () => ConsoleReading | null
  onKeyboard: () => void
  /** Whether the machine's sound plays, or null for one that sends none. */
  sound: boolean | null
  onSound: (on: boolean) => void
  /** What the way to this machine does to the picture, for the picture's panel. */
  pictureNote?: ReactNode
  /** What the caller says about this connection. */
  badge?: ReactNode
}

/** The controls of the VNC console: keys, clipboard, sound and how the picture is sent. */
export const ConsoleToolbar = ({
  viewOnly,
  control,
  clipboardCapability,
  clipboardInfo,
  clipboardReceived,
  clipboardSync,
  quality,
  scaling,
  resizeDisabled,
  onSendChord,
  onSendClipboard,
  onClipboardSync,
  onRefreshClipboard,
  onQuality,
  onScaling,
  onReading,
  onKeyboard,
  sound,
  onSound,
  pictureNote,
  badge,
  ...frame
}: ConsoleToolbarProps) => {
  const { connected } = frame
  const t = useTranslations('virtualMachines.console.toolbar')
  const desktop = useDesktopViewport() === true

  const keyboard: ConsoleTool = {
    id: 'keyboard',
    label: t('keyboard'),
    icon: <IconKeyboard />,
    quick: true,
    disabled: !connected || viewOnly,
    onSelect: onKeyboard
  }
  const keys: ConsoleTool = {
    id: 'keys',
    label: t('sendKeys'),
    icon: <IconCommand />,
    named: true,
    disabled: !connected || viewOnly,
    panel: close => (
      <ConsoleSendKeysPanel
        onSend={onSendChord}
        onShortcut={desktop ? undefined : close}
      />
    )
  }
  const clipboardTool: ConsoleTool = {
    id: 'clipboard',
    label: t('clipboard'),
    icon: <IconClipboard />,
    named: true,
    quick: true,
    disabled: !connected,
    panel: () => (
      <ConsoleClipboardPanel
        info={clipboardInfo}
        capability={clipboardCapability}
        canSend={!viewOnly}
        received={clipboardReceived}
        sync={clipboardSync}
        onSync={onClipboardSync}
        onSend={onSendClipboard}
        onRefresh={onRefreshClipboard}
      />
    )
  }
  const soundTool: ConsoleTool = {
    id: 'sound',
    label: t('sound'),
    icon: sound ? <IconVolume /> : <IconVolumeOff />,
    pressed: sound === true,
    disabled: !connected,
    onSelect: () => onSound(!sound)
  }
  const picture: ConsoleTool = {
    id: 'picture',
    label: t('streaming'),
    icon: <IconAdjustments />,
    panel: () => (
      <ConsoleStreamingPanel
        quality={quality}
        onQuality={onQuality}
        scaling={scaling}
        onScaling={onScaling}
        resizeDisabled={resizeDisabled}
        note={pictureNote}
        read={onReading}
      />
    )
  }

  return (
    <ConsoleToolbarFrame
      {...frame}
      tools={[
        ...(control && !desktop ? [keyboard] : []),
        ...(control ? [keys] : []),
        clipboardTool,
        ...(sound === null ? [] : [soundTool]),
        picture
      ]}
      badge={
        <>
          {viewOnly ? <Badge variant='neutral'>{t('viewOnly')}</Badge> : null}
          {badge}
        </>
      }
    />
  )
}

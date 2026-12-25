'use client'

import { useState, type ReactNode } from 'react'
import { IconAdjustments, IconClipboard, IconCommand, IconKeyboard } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { ConsoleClipboardPanel, type ConsoleClipboardInfo } from './console-clipboard-panel'
import { ConsoleSendKeysPanel } from './console-send-keys-panel'
import { ConsoleStreamingPanel, type ConsoleReading } from './console-streaming-panel'
import { ConsoleToolbarFrame, IconAction, type ConsoleToolbarFrameProps } from './console-toolbar-frame'
import { ConsoleToolbarPanel } from './console-toolbar-panel'
import type { ConsoleChord } from './console-keys'
import type { ConsoleQuality } from './console-quality'
import type { ConsoleScalingMode } from './console-session'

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
  /** What the caller says about this connection. */
  badge?: ReactNode
}

/** The controls of the VNC console: keys, clipboard and how the picture is sent. */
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
  badge,
  ...frame
}: ConsoleToolbarProps) => {
  const { connected, fullscreen } = frame
  const t = useTranslations('virtualMachines.console.toolbar')
  const desktop = useDesktopViewport() === true
  const [open, setOpen] = useState<'keys' | 'clipboard' | 'streaming' | null>(null)
  const panel = (name: NonNullable<typeof open>) => ({
    open: open === name,
    onOpenChange: (next: boolean) =>
      setOpen(current => {
        if (next) return name
        // Another panel may have opened since.
        return current === name ? null : current
      })
  })
  const named = desktop && !fullscreen
  const align = fullscreen ? 'center' : 'start'

  const viewOnlyBadge = viewOnly ? <Badge variant='neutral'>{t('viewOnly')}</Badge> : null
  const input = (
    <>
      {control ? (
        <ConsoleToolbarPanel
          {...panel('keys')}
          label={t('sendKeys')}
          icon={<IconCommand />}
          named={named}
          align={align}
          className='w-140'
          disabled={!connected || viewOnly}
        >
          <ConsoleSendKeysPanel
            onSend={onSendChord}
            onShortcut={() => setOpen(null)}
          />
        </ConsoleToolbarPanel>
      ) : null}
      <ConsoleToolbarPanel
        {...panel('clipboard')}
        label={t('clipboard')}
        icon={<IconClipboard />}
        named={named}
        align={align}
        disabled={!connected}
      >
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
      </ConsoleToolbarPanel>
      {!desktop && control ? (
        <IconAction
          label={t('keyboard')}
          disabled={!connected || viewOnly}
          onClick={onKeyboard}
        >
          <IconKeyboard />
        </IconAction>
      ) : null}
    </>
  )
  const streaming = (
    <ConsoleToolbarPanel
      {...panel('streaming')}
      label={t('streaming')}
      icon={<IconAdjustments />}
      align={fullscreen ? 'center' : 'end'}
    >
      <ConsoleStreamingPanel
        quality={quality}
        onQuality={onQuality}
        scaling={scaling}
        onScaling={onScaling}
        resizeDisabled={resizeDisabled}
        read={onReading}
      />
    </ConsoleToolbarPanel>
  )

  return (
    <ConsoleToolbarFrame
      {...frame}
      input={input}
      badge={
        <>
          {viewOnlyBadge}
          {badge}
        </>
      }
      view={streaming}
    />
  )
}

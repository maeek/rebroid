'use client'

import { useState, type ReactNode } from 'react'
import {
  IconAdjustments,
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconClipboard,
  IconDotsVertical,
  IconExternalLink,
  IconKeyboard,
  IconPictureInPicture,
  IconPlugConnectedX,
  IconCommand
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { FloatingToolbar } from '@/shared/ui/floating-toolbar/floating-toolbar'
import { ConsoleClipboardPanel, type ConsoleClipboardInfo } from './console-clipboard-panel'
import { ConsoleSendKeysPanel } from './console-send-keys-panel'
import { ConsoleStreamingPanel, type ConsoleReading } from './console-streaming-panel'
import { ConsoleToolbarPanel } from './console-toolbar-panel'
import type { ConsoleChord } from './console-keys'
import type { ConsoleQuality } from './console-quality'
import type { ConsoleScalingMode } from './console-session'
import type { Route } from 'next'

type ConsoleToolbarProps = {
  /** The console is connected: input actions need a live session. */
  connected: boolean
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
  /** The player has the whole display. The bar then floats over the screen and folds away. */
  fullscreen: boolean
  fullPageHref?: Route
  onPin?: () => void
  onSendChord: (chord: ConsoleChord) => void
  onSendClipboard: (text: string) => void
  onClipboardSync: (on: boolean) => void
  /** Reads the clipboard's state again while its panel is open. */
  onRefreshClipboard?: () => Promise<unknown>
  onQuality: (quality: ConsoleQuality) => void
  onScaling: (mode: ConsoleScalingMode) => void
  onReading: () => ConsoleReading | null
  onToggleFullscreen: () => void
  onKeyboard: () => void
  onDisconnect: () => void
}

const IconAction = ({
  label,
  disabled,
  onClick,
  children
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
)

/**
 * The console's controls: a slim bar above the screen with what goes to the machine on the left and what is about the
 * view on the right. On narrow screens the secondary actions collapse into a menu.
 */
export const ConsoleToolbar = ({
  connected,
  viewOnly,
  control,
  clipboardCapability,
  clipboardInfo,
  clipboardReceived,
  clipboardSync,
  quality,
  scaling,
  resizeDisabled,
  fullscreen,
  fullPageHref,
  onPin,
  onSendChord,
  onSendClipboard,
  onClipboardSync,
  onRefreshClipboard,
  onQuality,
  onScaling,
  onReading,
  onToggleFullscreen,
  onKeyboard,
  onDisconnect
}: ConsoleToolbarProps) => {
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
  const fullscreenAction = (
    <IconAction
      label={fullscreen ? t('exitFullscreen') : t('fullscreen')}
      onClick={onToggleFullscreen}
    >
      {fullscreen ? <IconArrowsMinimize /> : <IconArrowsMaximize />}
    </IconAction>
  )
  const disconnectAction = (
    <IconAction
      label={t('disconnect')}
      disabled={!connected}
      onClick={onDisconnect}
    >
      <IconPlugConnectedX />
    </IconAction>
  )

  if (fullscreen) {
    return (
      <FloatingToolbar
        start='center'
        fades
        labels={{
          toolbar: t('floating'),
          title: t('controls'),
          move: t('moveControls'),
          show: t('showControls'),
          hide: t('hideControls')
        }}
        actions={fullscreenAction}
      >
        <div className='flex items-center justify-center gap-1 border-t border-surface-border/60 p-1'>
          {viewOnlyBadge}
          {input}
          {streaming}
          {disconnectAction}
        </div>
      </FloatingToolbar>
    )
  }

  return (
    <div
      data-slot='console-toolbar'
      className='flex min-h-10 items-center gap-1 border-b border-border/60 px-2'
    >
      {input}
      {viewOnlyBadge}
      <span className='flex-1' />
      {streaming}
      {desktop ? (
        <>
          {onPin ? (
            <IconAction
              label={t('pin')}
              onClick={onPin}
            >
              <IconPictureInPicture />
            </IconAction>
          ) : null}
          {fullPageHref ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  asChild
                  variant='ghost'
                  size='icon-sm'
                >
                  <Link
                    href={fullPageHref}
                    aria-label={t('openFullPage')}
                  >
                    <IconExternalLink />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('openFullPage')}</TooltipContent>
            </Tooltip>
          ) : null}
          {fullscreenAction}
          {disconnectAction}
        </>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={t('more')}
            >
              <IconDotsVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end'>
            <DropdownMenuItem onSelect={onToggleFullscreen}>{t('fullscreen')}</DropdownMenuItem>
            {fullPageHref ? (
              <DropdownMenuItem asChild>
                <Link href={fullPageHref}>{t('openFullPage')}</Link>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              disabled={!connected}
              onSelect={onDisconnect}
            >
              {t('disconnect')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

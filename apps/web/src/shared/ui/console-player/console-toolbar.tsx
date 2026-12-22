'use client'

import { useState, type ReactNode } from 'react'
import {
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { ConsoleClipboardPanel, type ConsoleClipboardInfo } from './console-clipboard-panel'
import { ConsoleSendKeysPanel } from './console-send-keys-panel'
import { scalingModes, type ConsoleScalingMode } from './console-session'
import { ConsoleToolbarPanel } from './console-toolbar-panel'
import type { ConsoleChord } from './console-keys'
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
  scaling: ConsoleScalingMode
  /** Resize guest is unavailable: no control, or an automation holds the resolution. */
  resizeDisabled: boolean
  keyboardLayout?: string
  fullscreen: boolean
  fullPageHref?: Route
  onPin?: () => void
  onSendChord: (chord: ConsoleChord) => void
  onSendClipboard: (text: string) => void
  /** Reads the clipboard's state again while its panel is open. */
  onRefreshClipboard?: () => Promise<unknown>
  onScaling: (mode: ConsoleScalingMode) => void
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

/** The slim chrome bar above the screen. On narrow screens the secondary actions collapse into a menu. */
export const ConsoleToolbar = ({
  connected,
  viewOnly,
  control,
  clipboardCapability,
  clipboardInfo,
  clipboardReceived,
  scaling,
  resizeDisabled,
  keyboardLayout,
  fullscreen,
  fullPageHref,
  onPin,
  onSendChord,
  onSendClipboard,
  onRefreshClipboard,
  onScaling,
  onToggleFullscreen,
  onKeyboard,
  onDisconnect
}: ConsoleToolbarProps) => {
  const t = useTranslations('virtualMachines.console.toolbar')
  const tScaling = useTranslations('virtualMachines.console.scaling')
  const desktop = useDesktopViewport() === true
  const [keysOpen, setKeysOpen] = useState(false)
  const [clipboardOpen, setClipboardOpen] = useState(false)

  const scalingMenu = (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel>{tScaling('label')}</DropdownMenuLabel>
      </DropdownMenuGroup>
      <DropdownMenuRadioGroup
        value={scaling}
        onValueChange={onScaling}
      >
        {scalingModes.map(mode => (
          <DropdownMenuRadioItem
            key={mode}
            value={mode}
            disabled={mode === 'resize' && resizeDisabled}
          >
            {tScaling(mode)}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      {resizeDisabled ? (
        <p className='px-2 py-1.5 text-xs text-foreground-muted'>{tScaling('resizeUnavailable')}</p>
      ) : null}
    </>
  )

  return (
    <div
      data-slot='console-toolbar'
      className='flex min-h-10 items-center gap-1 border-b border-border/60 px-2'
    >
      {viewOnly ? <Badge variant='neutral'>{t('viewOnly')}</Badge> : null}
      <span className='min-w-0 flex-1 truncate px-1 text-xs text-foreground-muted'>
        {keyboardLayout ? t('keyboardLayout', { layout: keyboardLayout }) : null}
      </span>

      {control ? (
        <ConsoleToolbarPanel
          label={t('sendKeys')}
          icon={<IconCommand />}
          open={keysOpen}
          onOpenChange={setKeysOpen}
          disabled={!connected || viewOnly}
        >
          <ConsoleSendKeysPanel
            onSend={chord => {
              onSendChord(chord)
              setKeysOpen(false)
            }}
          />
        </ConsoleToolbarPanel>
      ) : null}
      <ConsoleToolbarPanel
        label={t('clipboard')}
        icon={<IconClipboard />}
        open={clipboardOpen}
        onOpenChange={setClipboardOpen}
        disabled={!connected}
      >
        <ConsoleClipboardPanel
          info={clipboardInfo}
          capability={clipboardCapability}
          canSend={!viewOnly}
          received={clipboardReceived}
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

      {desktop ? (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type='button'
                variant='ghost'
                size='sm'
              >
                {tScaling(scaling)}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end'>{scalingMenu}</DropdownMenuContent>
          </DropdownMenu>
          <IconAction
            label={fullscreen ? t('exitFullscreen') : t('fullscreen')}
            onClick={onToggleFullscreen}
          >
            {fullscreen ? <IconArrowsMinimize /> : <IconArrowsMaximize />}
          </IconAction>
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
          <IconAction
            label={t('disconnect')}
            disabled={!connected}
            onClick={onDisconnect}
          >
            <IconPlugConnectedX />
          </IconAction>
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
            {scalingMenu}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onToggleFullscreen}>
              {fullscreen ? t('exitFullscreen') : t('fullscreen')}
            </DropdownMenuItem>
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

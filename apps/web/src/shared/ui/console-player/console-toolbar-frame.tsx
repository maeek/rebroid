'use client'

import type { ReactNode } from 'react'
import {
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconDotsVertical,
  IconExternalLink,
  IconPictureInPicture,
  IconPlugConnectedX
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { FloatingToolbar } from '@/shared/ui/floating-toolbar/floating-toolbar'
import type { Route } from 'next'

/** What every console's toolbar gets from the player, whatever the console speaks. */
export type ConsoleToolbarFrameProps = {
  /** The console is connected: input actions need a live session. */
  connected: boolean
  /** The player has the whole display. The bar then floats over the screen and folds away. */
  fullscreen: boolean
  fullPageHref?: Route
  onPin?: () => void
  onToggleFullscreen: () => void
  onDisconnect: () => void
  /** The choice between the machine's screens. Fullscreen leaves it out. */
  switcher?: ReactNode
}

export const IconAction = ({
  label,
  disabled,
  pressed,
  onClick,
  children
}: {
  label: string
  disabled?: boolean
  /** Whether it is on, for an action that switches something. */
  pressed?: boolean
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
        aria-pressed={pressed}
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
 * A slim bar above the screen with what goes to the machine on the left and what is about the view on the right. On
 * narrow screens the secondary actions collapse into a menu.
 */
export const ConsoleToolbarFrame = ({
  connected,
  fullscreen,
  fullPageHref,
  onPin,
  onToggleFullscreen,
  onDisconnect,
  switcher,
  input,
  badge,
  view
}: ConsoleToolbarFrameProps & {
  /** What goes to the machine. */
  input: ReactNode
  badge?: ReactNode
  /** How the picture shows. */
  view: ReactNode
}) => {
  const t = useTranslations('virtualMachines.console.toolbar')
  const desktop = useDesktopViewport() === true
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
          {badge}
          {input}
          {view}
          {disconnectAction}
        </div>
      </FloatingToolbar>
    )
  }

  return (
    <>
      {switcher && !desktop ? <div className='border-b border-border/60 p-1'>{switcher}</div> : null}
      <div
        data-slot='console-toolbar'
        className='flex min-h-10 items-center gap-1 border-b border-border/60 px-2'
      >
        {switcher && desktop ? (
          <>
            <div className='-ms-1 min-w-0'>{switcher}</div>
            <span
              aria-hidden
              className='mx-1 h-5 w-px shrink-0 bg-foreground/20'
            />
          </>
        ) : null}
        {input}
        {badge}
        <span className='flex-1' />
        {view}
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
    </>
  )
}

'use client'

import { useContext, useState, type ReactNode } from 'react'
import {
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconDots,
  IconExternalLink,
  IconPictureInPicture,
  IconPlugConnectedX
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { cn } from '@/lib/utils'
import { ViewerTopBar } from '@/shared/ui/device-page/viewer-top-bar'
import { FloatingToolbar } from '@/shared/ui/floating-toolbar/floating-toolbar'
import { ConsolePanel } from './console-panel'
import type { ConsoleTool } from './console-tool'
import type { Route } from 'next'

/** What every console's toolbar gets from the player, whatever the console speaks. */
export type ConsoleToolbarFrameProps = {
  /** The console is connected: input actions need a live session. */
  connected: boolean
  /** The player has the whole display. The bar then floats over the screen and folds away. */
  fullscreen: boolean
  /** The element around the screen, which panels open in on desktop. */
  panelHost: HTMLElement | null
  fullPageHref?: Route
  onPin?: () => void
  onToggleFullscreen: () => void
  onDisconnect: () => void
  /** The choice between the machine's screens. Fullscreen leaves it out. */
  switcher?: ReactNode
}

const menuPanel = 'menu'
const menuRowClassName = 'h-11 w-full justify-start gap-3 px-3 text-sm font-normal'

const ToolButton = ({
  tool: { label, icon, disabled, pressed, named = false, panel, onSelect },
  open,
  onPanel,
  touch
}: {
  tool: ConsoleTool
  open: boolean
  onPanel: () => void
  /** Large enough for a thumb, whatever the pointer says. */
  touch?: boolean
}) => (
  <Tooltip disabled={named}>
    <TooltipTrigger asChild>
      <Button
        type='button'
        variant='ghost'
        size={named ? 'sm' : 'icon-sm'}
        aria-label={named ? undefined : label}
        aria-pressed={pressed}
        aria-expanded={panel === undefined ? undefined : open}
        disabled={disabled}
        onClick={onSelect ?? onPanel}
        className={cn(open && 'bg-control text-foreground', touch && 'size-11')}
      >
        {icon}
        {named ? label : null}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
)

const Separator = () => (
  <span
    aria-hidden
    className='mx-1 h-5 w-px shrink-0 bg-foreground/20'
  />
)

const mayFillDisplay = () => typeof document !== 'undefined' && document.fullscreenEnabled !== false

/**
 * The controls of a screen. On desktop they are a slim bar: what acts at once on the left, and on the right what opens
 * beside the screen and what is about its window. A page with a top bar for its screen has them there, and on phones
 * all but the quick ones are in a menu. Fullscreen floats them over the screen.
 */
export const ConsoleToolbarFrame = ({
  connected,
  fullscreen,
  panelHost,
  fullPageHref,
  onPin,
  onToggleFullscreen,
  onDisconnect,
  switcher,
  actions = [],
  tools,
  badge,
  hint
}: ConsoleToolbarFrameProps & {
  /** What acts on the machine at once. */
  actions?: readonly ConsoleTool[]
  tools: readonly ConsoleTool[]
  badge?: ReactNode
  /** What the bar says beside the tools on a wide screen. */
  hint?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.console.toolbar')
  const topBar = useContext(ViewerTopBar)
  const desktop = useDesktopViewport() === true
  const [openPanel, setOpenPanel] = useState<string | null>(null)
  /** The open panel came from the phone's menu, so it has a way back there. */
  const [fromMenu, setFromMenu] = useState(false)

  const all = [...actions, ...tools]
  const opened = all.find(tool => tool.id === openPanel && tool.panel !== undefined && !tool.disabled)
  const toggle = (id: string) => {
    setFromMenu(false)
    setOpenPanel(current => (current === id ? null : id))
  }
  const button = (tool: ConsoleTool, options: { named?: boolean; touch?: boolean } = {}) => (
    <ToolButton
      key={tool.id}
      tool={{ ...tool, named: tool.named && options.named }}
      open={opened?.id === tool.id}
      onPanel={() => toggle(tool.id)}
      touch={options.touch}
    />
  )
  const fullscreenLabel = fullscreen ? t('exitFullscreen') : t('fullscreen')
  const fullscreenTool: ConsoleTool = {
    id: 'fullscreen',
    label: fullscreenLabel,
    icon: fullscreen ? <IconArrowsMinimize /> : <IconArrowsMaximize />,
    onSelect: onToggleFullscreen
  }
  const disconnectTool: ConsoleTool = {
    id: 'disconnect',
    label: t('disconnect'),
    icon: <IconPlugConnectedX />,
    disabled: !connected,
    onSelect: onDisconnect
  }

  const menuRows = [...all.filter(tool => !tool.quick), ...(mayFillDisplay() && !fullscreen ? [fullscreenTool] : [])]
  const menu = (
    <div className='-mx-2 grid'>
      {menuRows.map(tool => (
        <Button
          key={tool.id}
          type='button'
          variant='ghost'
          className={menuRowClassName}
          aria-pressed={tool.pressed}
          disabled={tool.disabled}
          onClick={() => {
            if (tool.onSelect) {
              setOpenPanel(null)
              tool.onSelect()
              return
            }
            setFromMenu(true)
            setOpenPanel(tool.id)
          }}
        >
          {tool.icon}
          {tool.label}
        </Button>
      ))}
      {fullPageHref && !fullscreen ? (
        <Button
          asChild
          variant='ghost'
          className={menuRowClassName}
        >
          <Link href={fullPageHref}>
            <IconExternalLink aria-hidden />
            {t('openFullPage')}
          </Link>
        </Button>
      ) : null}
      <Button
        type='button'
        variant='ghost'
        className={menuRowClassName}
        disabled={!connected}
        onClick={() => {
          setOpenPanel(null)
          onDisconnect()
        }}
      >
        {disconnectTool.icon}
        {disconnectTool.label}
      </Button>
    </div>
  )

  const inMenu = !desktop && openPanel === menuPanel
  const panel = (
    <ConsolePanel
      title={inMenu ? t('tools') : (opened?.label ?? '')}
      open={inMenu || opened !== undefined}
      host={panelHost}
      onOpenChange={next => {
        if (!next) setOpenPanel(null)
      }}
      onBack={fromMenu && !inMenu ? () => setOpenPanel(menuPanel) : undefined}
    >
      {inMenu ? menu : opened?.panel?.(() => setOpenPanel(null))}
    </ConsolePanel>
  )
  const phoneTools = (
    <>
      {all.filter(tool => tool.quick).map(tool => button(tool, { touch: true }))}
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        className='size-11'
        aria-label={t('more')}
        aria-expanded={inMenu}
        onClick={() => {
          setFromMenu(false)
          setOpenPanel(menuPanel)
        }}
      >
        <IconDots />
      </Button>
    </>
  )

  if (fullscreen) {
    return (
      <>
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
          actions={button(fullscreenTool)}
        >
          <div className='flex items-center justify-center gap-1 border-t border-surface-border/60 p-1'>
            {badge}
            {desktop ? (
              <>
                {all.map(tool => button(tool))}
                {button(disconnectTool)}
              </>
            ) : (
              phoneTools
            )}
          </div>
        </FloatingToolbar>
        {panel}
      </>
    )
  }

  if (!desktop) {
    const bar = (
      <div
        role='group'
        aria-label={t('tools')}
        data-slot='console-toolbar'
        className='flex items-center justify-end'
      >
        {phoneTools}
      </div>
    )
    return (
      <>
        {topBar ? (
          <>
            {topBar.title && switcher ? createPortal(switcher, topBar.title) : null}
            {topBar.tools ? createPortal(bar, topBar.tools) : null}
          </>
        ) : (
          <div className='flex min-h-11 shrink-0 items-center gap-2 border-b border-border/60 px-2'>
            <div className='relative min-w-0 flex-1'>{switcher}</div>
            {bar}
          </div>
        )}
        {badge ? <div className='pointer-events-none absolute top-2 left-2 z-10 empty:hidden'>{badge}</div> : null}
        {panel}
      </>
    )
  }

  const bar = (
    <div
      role='group'
      aria-label={t('tools')}
      data-slot='console-toolbar'
      className={cn('flex min-w-0 items-center gap-1', topBar ? 'flex-1' : 'min-h-10 border-b border-border/60 px-2')}
    >
      {switcher ? (
        <>
          <div className='-ms-1 min-w-0'>{switcher}</div>
          {actions.length > 0 ? <Separator /> : null}
        </>
      ) : null}
      {actions.map(tool => button(tool, { named: true }))}
      {badge}
      <span className='flex-1' />
      {hint}
      {tools.map(tool => button(tool, { named: true }))}
      <Separator />
      {onPin ? button({ id: 'pin', label: t('pin'), icon: <IconPictureInPicture />, onSelect: onPin }) : null}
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
      {button(fullscreenTool)}
      {button(disconnectTool)}
    </div>
  )
  return (
    <>
      {topBar ? topBar.tools && createPortal(bar, topBar.tools) : bar}
      {panel}
    </>
  )
}

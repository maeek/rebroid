'use client'

import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { PortalContainerContext } from '@/components/ui/portal-container'
import { useFailureText } from '@/hooks/use-failure-text'
import { cn } from '@/lib/utils'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'
import {
  clampConsoleHeight,
  heightForAspect,
  maxConsoleHeight,
  useConsoleHeight,
  useConsoleScaling
} from './console-preferences'
import {
  closureOffersReconnect,
  type ConsoleAutomationState,
  type ConsoleBlockKind,
  type ConsoleClosure,
  type ConsoleSession,
  type ConsoleSessionFactory
} from './console-session'
import { ConsoleSplitter } from './console-splitter'
import { ConsoleToolbar } from './console-toolbar'
import { useConsoleConnection } from './use-console-connection'
import type { ConsoleClipboardInfo } from './console-clipboard-panel'
import type { ConsoleScreenHandle } from './console-screen'
import type { VirtualMachineKeyboardLayout } from '@/shared/contracts/virtual-machines'
import type { Route } from 'next'

/** noVNC loads in the browser only, so it never reaches the server bundle. */
const ConsoleScreen = dynamic(() => import('./console-screen'), { ssr: false })

/** A state in the mini-player's small frame: the title and the actions, which work once the player expands. */
const MiniState = ({ title, actions }: { title: ReactNode; actions?: StateViewAction[] }) => (
  <div className='flex max-w-full flex-col items-center gap-2 p-2 text-center'>
    <p className='text-xs text-balance text-foreground-muted'>{title}</p>
    {actions?.length ? (
      <div className='flex flex-wrap justify-center gap-2'>
        {actions.map(action => (
          <Button
            key={action.label}
            size='sm'
            variant='outline'
            disabled={action.pending}
            onClick={action.onClick}
          >
            {action.label}
          </Button>
        ))}
      </div>
    ) : null}
  </div>
)

const StatePanel = ({ mini, ...props }: ComponentProps<typeof StateView> & { mini: boolean }) =>
  mini ? (
    <MiniState
      title={props.title}
      actions={props.actions}
    />
  ) : (
    <StateView {...props} />
  )

/** The viewport height the player leaves for the page header. */
const headerAllowance = 56

const unavailableClosures: readonly ConsoleClosure[] = ['console_auth_unsupported', 'protocol_error', 'limit']

const subscribeToViewport = (onChange: () => void) => {
  window.addEventListener('resize', onChange)
  return () => window.removeEventListener('resize', onChange)
}

const useMaxConsoleHeight = () =>
  useSyncExternalStore(
    subscribeToViewport,
    () => maxConsoleHeight(window.innerHeight, headerAllowance),
    () => maxConsoleHeight(800, headerAllowance)
  )

export type ConsolePlayerProps = {
  /** Mints a session. The player calls it on every connect and reconnect. */
  createSession: ConsoleSessionFactory
  /** Why no session can open, when the caller already knows: the screen shows this state and mints nothing. */
  block?: ConsoleBlockKind | null
  /** One line of detail for the block, such as the setup reason. */
  blockDetail?: string
  /** What each block offers: Start, Set up console, Shut down, the host link. The player adds Retry for a session limit. */
  blockActions?: Partial<Record<ConsoleBlockKind, StateViewAction[]>>
  /** Whether the page reads the machine as running. A console whose machine stopped reconnects only while it does. */
  machineRunning: boolean
  clipboard: ConsoleClipboardInfo
  /** Reads `clipboard` again; the player calls it while the clipboard panel is open. */
  onRefreshClipboard?: () => Promise<unknown>
  /** What the account may do, for the toolbar before a session says. */
  capabilities: { control: boolean; clipboard: boolean }
  automation?: ConsoleAutomationState
  /** The guest's keyboard layout, for the text the on-screen keyboard types. */
  keyboardLayout?: VirtualMachineKeyboardLayout
  /** The full-page route; omit it on the full page itself. */
  fullPageHref?: Route
  /** Fill the parent's height, as the full-page route does, with no splitter. */
  fill?: boolean
  /** `mini` shows only the screen, scaled to fit and filling its parent, for the mini-player. */
  variant?: 'inline' | 'mini'
  /** Moves the console to the mini-player. Omit it where there is none. */
  onPin?: () => void
  /** Tells the caller why the console is closed, or null while it is not. */
  onClosure?: (closure: ConsoleClosure | null) => void
  className?: string
  /** The caller's dialogs. Inside the player they show in fullscreen too. */
  children?: ReactNode
}

/**
 * The console player. It fetches no machine data: the caller supplies a session factory and the state around it.
 * It opens its own WebSocket and hands it to noVNC, so it reads the close code and reason.
 */
export const ConsolePlayer = ({
  createSession,
  block = null,
  blockDetail,
  blockActions,
  machineRunning,
  clipboard,
  onRefreshClipboard,
  capabilities,
  automation,
  keyboardLayout = 'us',
  fullPageHref,
  fill = false,
  variant = 'inline',
  onPin,
  onClosure,
  className,
  children
}: ConsolePlayerProps) => {
  const mini = variant === 'mini'
  const t = useTranslations('virtualMachines.console')
  const failureText = useFailureText()
  const { phase, reconnecting, lastSession, connect, disconnect, connected, closed } = useConsoleConnection({
    createSession,
    block,
    machineRunning
  })
  const [height, setHeight] = useConsoleHeight()
  const [scaling, setScaling] = useConsoleScaling()
  /** The player's own element while it is fullscreen. */
  const [fullscreenElement, setFullscreenElement] = useState<HTMLElement | null>(null)
  const fullscreen = fullscreenElement !== null
  const [received, setReceived] = useState<string | null>(null)
  /** What the on-screen keyboard could not type, and the session it was meant for. */
  const [untyped, setUntyped] = useState<{ characters: string; session: ConsoleSession | null } | null>(null)
  const max = useMaxConsoleHeight()
  const root = useRef<HTMLDivElement>(null)
  const screen = useRef<ConsoleScreenHandle>(null)
  const keyboard = useRef<HTMLInputElement>(null)
  /** The screen had the focus when its session ended, so the next one takes it back. */
  const refocus = useRef(false)

  useEffect(() => {
    const onChange = () => setFullscreenElement(document.fullscreenElement === root.current ? root.current : null)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const session = phase.kind === 'connecting' || phase.kind === 'connected' ? phase.session : null
  // Stays through a reconnect, so what it shows above the screen does not come and go with every attempt.
  const pointerSession = session ?? (reconnecting ? lastSession : null)
  const inputBlocked = automation?.active === true && automation.viewerInput === 'block'
  const control = (session?.capabilities.control ?? capabilities.control) && !inputBlocked
  const viewOnly = !control
  const resizeDisabled = !(session?.capabilities.control ?? capabilities.control) || automation?.active === true
  const effectiveScaling = mini || (scaling === 'resize' && resizeDisabled) ? 'fit' : scaling
  const shownHeight = clampConsoleHeight(height, max)

  const changeHeight = (next: number) => {
    setHeight(clampConsoleHeight(next, max))
  }
  const fitHeight = () => {
    const guest = screen.current?.guestSize()
    const width = root.current?.clientWidth
    if (!guest || !width) return
    const next = heightForAspect(width, guest, max)
    if (next !== null) changeHeight(next)
  }
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void root.current?.requestFullscreen()
  }

  const retryAction: StateViewAction = { label: t('actions.retry'), onClick: connect, retry: true }
  const connectAction: StateViewAction = { label: t('actions.connect'), onClick: connect }
  const reconnectAction: StateViewAction = { label: t('actions.reconnect'), onClick: connect }
  const cancelAction: StateViewAction = { label: t('actions.cancel'), onClick: disconnect }
  const shownBlock = block ?? (phase.kind === 'failed' ? phase.block : null)

  const stateContent = () => {
    if (shownBlock) {
      const own = blockActions?.[shownBlock] ?? []
      return (
        <StatePanel
          mini={mini}
          scope='grid'
          kind={shownBlock === 'stopped' ? 'not-applicable' : 'unavailable'}
          title={t(`state.${shownBlock}.title`)}
          description={blockDetail}
          actions={shownBlock === 'session-limit' ? [retryAction, ...own] : own}
        />
      )
    }
    if (phase.kind === 'failed') {
      return (
        <StatePanel
          mini={mini}
          scope='grid'
          kind='error'
          title={t('state.failed.title')}
          description={failureText.message(phase.error)}
          actions={[retryAction]}
        />
      )
    }
    if (phase.kind === 'closed') {
      return (
        <StatePanel
          mini={mini}
          scope='grid'
          kind={unavailableClosures.includes(phase.closure) ? 'unavailable' : 'not-applicable'}
          title={t(`closed.${phase.closure}`)}
          actions={closureOffersReconnect(phase.closure) ? [reconnectAction] : []}
        />
      )
    }
    if (phase.kind === 'disconnected') {
      return (
        <StatePanel
          mini={mini}
          scope='grid'
          kind='not-applicable'
          title={t('state.disconnected.title')}
          actions={[connectAction]}
        />
      )
    }
    return null
  }

  const statePanel = stateContent()
  const connecting = !shownBlock && (reconnecting !== null || phase.kind === 'minting' || phase.kind === 'connecting')
  const fills = fill || fullscreen || mini
  const phaseName = shownBlock ? 'blocked' : phase.kind
  const closure = phase.kind === 'closed' && !shownBlock ? phase.closure : null
  const reportClosure = useEffectEvent((value: ConsoleClosure | null) => onClosure?.(value))
  useEffect(() => reportClosure(closure), [closure])

  return (
    <PortalContainerContext value={fullscreenElement ?? undefined}>
      <div
        ref={root}
        role='region'
        aria-label={t('label')}
        data-slot='console-player'
        data-state={phaseName}
        data-fullscreen={fullscreen || undefined}
        className={cn(
          'flex min-w-0 flex-col overflow-hidden rounded-panel border border-border/60 bg-surface',
          fills && 'h-full min-h-0',
          className
        )}
      >
        {mini ? null : (
          <ConsoleToolbar
            connected={phase.kind === 'connected' && !shownBlock}
            viewOnly={viewOnly}
            control={session?.capabilities.control ?? capabilities.control}
            clipboardCapability={session?.capabilities.clipboard ?? capabilities.clipboard}
            clipboardInfo={clipboard}
            clipboardReceived={received}
            scaling={effectiveScaling}
            resizeDisabled={resizeDisabled}
            keyboardLayout={keyboardLayout}
            fullscreen={fullscreen}
            fullPageHref={fullPageHref}
            onSendChord={chord => screen.current?.sendChord(chord)}
            onSendClipboard={text => screen.current?.pasteClipboard(text)}
            onRefreshClipboard={onRefreshClipboard}
            onScaling={setScaling}
            onToggleFullscreen={toggleFullscreen}
            onKeyboard={() => keyboard.current?.focus()}
            onDisconnect={disconnect}
            onPin={onPin}
          />
        )}
        {automation?.active && !mini ? (
          <Notice
            className='rounded-none border-x-0'
            description={inputBlocked ? t('automation.blocked') : t('automation.active')}
          />
        ) : null}
        {pointerSession?.pointer === 'relative-only' && pointerSession.capabilities.control && !mini ? (
          <Notice
            className='rounded-none border-x-0'
            description={t('relativePointer')}
          />
        ) : null}
        {untyped?.characters && untyped.session === session && !mini ? (
          <Notice
            className='rounded-none border-x-0'
            description={t('untyped', { characters: untyped.characters })}
          />
        ) : null}
        <div
          data-slot='console-frame'
          className={cn('relative min-h-0 bg-black', fills && 'flex-1')}
          style={fills ? undefined : { height: shownHeight }}
        >
          {session && !shownBlock ? (
            <ConsoleScreen
              key={session.url}
              handle={screen}
              url={session.url}
              viewOnly={viewOnly}
              scaling={effectiveScaling}
              onConnected={() => {
                connected()
                if (refocus.current && document.activeElement === document.body) screen.current?.focus()
                refocus.current = false
              }}
              onClosed={({ reason, focused }) => {
                if (focused) refocus.current = true
                closed(reason)
              }}
              onClipboard={setReceived}
            />
          ) : null}
          {connecting ? (
            <div className='absolute inset-0 flex items-center justify-center bg-surface/90'>
              <StatePanel
                mini={mini}
                scope='grid'
                kind='loading'
                title={reconnecting ? t('state.reconnecting.title') : t('state.connecting.title')}
                description={reconnecting?.closure ? t(`closed.${reconnecting.closure}`) : undefined}
                actions={
                  reconnecting ? [{ label: t('actions.reconnectNow'), onClick: connect }, cancelAction] : [cancelAction]
                }
              />
            </div>
          ) : null}
          {statePanel ? (
            <div className='absolute inset-0 flex items-center justify-center bg-surface'>{statePanel}</div>
          ) : null}
          <input
            ref={keyboard}
            aria-label={t('toolbar.keyboard')}
            className='pointer-events-none absolute size-px opacity-0'
            autoCapitalize='off'
            autoComplete='off'
            autoCorrect='off'
            spellCheck={false}
            tabIndex={-1}
            onInput={event => {
              const input = event.currentTarget
              if (input.value)
                setUntyped({ characters: screen.current?.sendText(input.value, keyboardLayout) ?? '', session })
              input.value = ''
            }}
            onBlur={() => setUntyped(null)}
            onKeyDown={event => {
              const code = { Backspace: 0xff08, Enter: 0xff0d, Tab: 0xff09, Escape: 0xff1b }[event.key]
              if (code === undefined) return
              event.preventDefault()
              screen.current?.tapKey({ keysym: code, code: event.key })
            }}
          />
        </div>
        {fills ? null : (
          <ConsoleSplitter
            height={shownHeight}
            max={max}
            onChange={changeHeight}
            onFit={fitHeight}
          />
        )}
        {children}
      </div>
    </PortalContainerContext>
  )
}

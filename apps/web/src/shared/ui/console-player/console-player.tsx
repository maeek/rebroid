'use client'

import {
  useCallback,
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
  consoleBlockFromError,
  consoleClosureOf,
  type ConsoleAutomationState,
  type ConsoleBlockKind,
  type ConsoleClosure,
  type ConsoleSession,
  type ConsoleSessionFactory
} from './console-session'
import { ConsoleSplitter } from './console-splitter'
import { ConsoleToolbar } from './console-toolbar'
import type { ConsoleClipboardInfo } from './console-clipboard-panel'
import type { ConsoleScreenHandle } from './console-screen'

/** noVNC loads in the browser only, so it never reaches the server bundle. */
const ConsoleScreen = dynamic(() => import('./console-screen'), { ssr: false })

/** A state in the mini-player's small frame: the title, and the first action, which shows once the player expands. */
const MiniState = ({ title, actions }: { title: ReactNode; actions?: StateViewAction[] }) => {
  const action = actions?.[0]
  return (
    <div className='flex max-w-full flex-col items-center gap-2 p-2 text-center'>
      <p className='text-xs text-balance text-foreground-muted'>{title}</p>
      {action ? (
        <Button
          size='sm'
          variant='outline'
          disabled={action.pending}
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      ) : null}
    </div>
  )
}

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

type Phase =
  | { kind: 'minting' }
  | { kind: 'connecting'; session: ConsoleSession }
  | { kind: 'connected'; session: ConsoleSession }
  | { kind: 'closed'; closure: ConsoleClosure }
  | { kind: 'failed'; block: ConsoleBlockKind | null; error: unknown }
  | { kind: 'disconnected' }

const unavailableClosures: readonly ConsoleClosure[] = [
  'upstream_failed',
  'console_auth_unsupported',
  'protocol_error',
  'slow_client',
  'limit',
  'lost'
]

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
  /** What each block offers: Start, Set up console, Reboot, the host link. The player adds Retry for a session limit. */
  blockActions?: Partial<Record<ConsoleBlockKind, StateViewAction[]>>
  /** Whether the machine runs. After a `machine_stopped` close the console reconnects once it runs again. */
  machineRunning: boolean
  clipboard: ConsoleClipboardInfo
  /** What the account may do, for the toolbar before a session says. */
  capabilities: { control: boolean; clipboard: boolean }
  automation?: ConsoleAutomationState
  keyboardLayout?: string
  /** The full-page route; omit it on the full page itself. */
  fullPageHref?: string
  /** Fill the parent's height, as the full-page route does, with no splitter. */
  fill?: boolean
  /** `mini` shows only the screen, scaled to fit and filling its parent, for the mini-player. */
  variant?: 'inline' | 'mini'
  /** Moves the console to the mini-player. Omit it where there is none. */
  onPin?: () => void
  /** Tells the caller why the console is closed, or null while it is not. */
  onClosure?: (closure: ConsoleClosure | null) => void
  className?: string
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
  capabilities,
  automation,
  keyboardLayout,
  fullPageHref,
  fill = false,
  variant = 'inline',
  onPin,
  onClosure,
  className
}: ConsolePlayerProps) => {
  const mini = variant === 'mini'
  const t = useTranslations('virtualMachines.console')
  const failureText = useFailureText()
  const [phase, setPhase] = useState<Phase>({ kind: 'minting' })
  const [height, setHeight] = useConsoleHeight()
  const [scaling, setScaling] = useConsoleScaling()
  const [fullscreen, setFullscreen] = useState(false)
  const [received, setReceived] = useState<string | null>(null)
  const max = useMaxConsoleHeight()
  const root = useRef<HTMLDivElement>(null)
  const screen = useRef<ConsoleScreenHandle>(null)
  const keyboard = useRef<HTMLInputElement>(null)
  const attempt = useRef<AbortController | null>(null)
  const sawStopped = useRef(false)

  const begin = useCallback(() => {
    attempt.current?.abort()
    const controller = new AbortController()
    attempt.current = controller
    createSession(controller.signal).then(
      session => {
        if (!controller.signal.aborted) setPhase({ kind: 'connecting', session })
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setPhase({ kind: 'failed', block: consoleBlockFromError(error), error })
      }
    )
  }, [createSession])

  // Cancel and Disconnect also end a mint still in flight, so it cannot reconnect once it resolves.
  const stop = () => {
    attempt.current?.abort()
    setPhase({ kind: 'disconnected' })
  }

  const connect = () => {
    setPhase({ kind: 'minting' })
    begin()
  }

  const beginEvent = useEffectEvent(begin)

  // A block that clears starts over from minting, not from whatever the console showed before it.
  const [shownBlockKey, setShownBlockKey] = useState(block)
  if (block !== shownBlockKey) {
    setShownBlockKey(block)
    if (!block) setPhase({ kind: 'minting' })
  }

  useEffect(() => {
    if (block) return
    beginEvent()
    return () => attempt.current?.abort()
  }, [block])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  // After the machine stopped, the console waits for it to run again, then mints a session for the new run.
  const connectEvent = useEffectEvent(connect)
  const closedBecauseStopped = phase.kind === 'closed' && phase.closure === 'machine_stopped'
  useEffect(() => {
    if (!closedBecauseStopped) {
      sawStopped.current = false
      return
    }
    if (!machineRunning) sawStopped.current = true
    else if (sawStopped.current) connectEvent()
  }, [closedBecauseStopped, machineRunning])

  const session = phase.kind === 'connecting' || phase.kind === 'connected' ? phase.session : null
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

  const retryAction: StateViewAction = { label: t('actions.retry'), onClick: () => connect(), retry: true }
  const connectAction: StateViewAction = { label: t('actions.connect'), onClick: () => connect() }
  const reconnectAction: StateViewAction = { label: t('actions.reconnect'), onClick: () => connect() }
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
  const connecting = !shownBlock && (phase.kind === 'minting' || phase.kind === 'connecting')
  const fills = fill || fullscreen || mini
  const phaseName = shownBlock ? 'blocked' : phase.kind
  const closure = phase.kind === 'closed' && !shownBlock ? phase.closure : null
  const reportClosure = useEffectEvent((value: ConsoleClosure | null) => onClosure?.(value))
  useEffect(() => reportClosure(closure), [closure])

  return (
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
          clipboardInfo={session ? { ...clipboard, state: session.clipboard } : clipboard}
          clipboardReceived={received}
          scaling={effectiveScaling}
          resizeDisabled={resizeDisabled}
          keyboardLayout={keyboardLayout}
          fullscreen={fullscreen}
          fullPageHref={fullPageHref}
          onSendChord={chord => screen.current?.sendChord(chord)}
          onSendClipboard={text => screen.current?.pasteClipboard(text)}
          onScaling={setScaling}
          onToggleFullscreen={toggleFullscreen}
          onKeyboard={() => keyboard.current?.focus()}
          onDisconnect={stop}
          onPin={onPin}
        />
      )}
      {automation?.active && !mini ? (
        <Notice
          className='rounded-none border-x-0'
          description={inputBlocked ? t('automation.blocked') : t('automation.active')}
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
            onConnected={() =>
              setPhase(current => (current.kind === 'connecting' ? { ...current, kind: 'connected' } : current))
            }
            onClosed={({ reason }) => setPhase({ kind: 'closed', closure: consoleClosureOf(reason) })}
            onClipboard={setReceived}
          />
        ) : null}
        {connecting ? (
          <div className='absolute inset-0 flex items-center justify-center bg-surface/90'>
            <StatePanel
              mini={mini}
              scope='grid'
              kind='loading'
              title={t('state.connecting.title')}
              actions={[{ label: t('actions.cancel'), onClick: stop }]}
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
            if (input.value) screen.current?.sendText(input.value)
            input.value = ''
          }}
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
    </div>
  )
}

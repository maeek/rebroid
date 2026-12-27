'use client'

import {
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type ReactNode
} from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DiffuseTransition } from '@/components/ui/diffuse-transition'
import { Notice } from '@/components/ui/notice'
import { PortalContainerContext } from '@/components/ui/portal-container'
import { useFailureText } from '@/hooks/use-failure-text'
import { useLingering } from '@/hooks/use-lingering'
import { ViewerTopBar } from '@/shared/ui/device-page/viewer-top-bar'
import { ScreenStage } from '@/shared/ui/screen-stage/screen-stage'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'
import { miniTerminalFontSize, useTerminalFontSize } from '@/shared/ui/terminal/terminal-font-size'
import { TerminalToolbar } from '@/shared/ui/terminal/terminal-toolbar'
import { ConsoleKeyBar } from './console-key-bar'
import { characterCap, chordOf, type ChordModifier } from './console-keys'
import { consoleMood } from './console-mood'
import {
  useConsoleClipboardSync,
  useConsoleQuality,
  useConsoleScaling,
  useRemoteDesktopSound
} from './console-preferences'
import { consoleScreens } from './console-screens'
import {
  closureOffersReconnect,
  isAccessRefusal,
  type ConsoleAutomationState,
  type ConsoleBlockKind,
  type ConsoleClosure,
  type ConsoleSession,
  type ConsoleSessionFactory
} from './console-session'
import { useConsoleTexts } from './console-texts'
import { ConsoleToolbar } from './console-toolbar'
import { RdpToolbar } from './rdp-toolbar'
import { touchKeysyms } from './rdp-touch-keyboard'
import { useConsoleConnection } from './use-console-connection'
import { useKeyboardInset } from './use-keyboard-inset'
import { usePlayerLayout } from './use-player-layout'
import type { ConsoleClipboardInfo } from './console-clipboard-panel'
import type { ConsoleScreenHandle, CopiedFile, RemoteDesktopOptions, SessionSignIn } from './console-screen-props'
import type { ConsoleToolbarFrameProps } from './console-toolbar-frame'
import type { VirtualMachineKeyboardLayout } from '@/shared/contracts/virtual-machines'
import type { HeldPicture } from '@/shared/ui/screen-stage/held-picture'
import type { Route } from 'next'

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
    <StateView
      {...props}
      icon={null}
    />
  )

/** How long a connected screen may stay black before it shows as it is: a guest that sleeps never draws. */
const blackScreenMs = 700
/** A machine that was just started takes longer to its first picture. */
const bootingScreenMs = 20_000
/** A started machine reads as stopped until the page hears of it. */
const startLingersMs = 600

/** The first Remote Desktop of a page also loads its player, and the orchestrator gives the guest 15 seconds. */
const remoteDesktopStepLimitMs = 60_000
/** The orchestrator gives a computer 15 seconds for each step of a sign-in over the socket, and closes it itself. */
const signInStepLimitMs = 30_000

/** Closures that the console words in its own way, and Remote Desktop in another. */
const remoteDesktopClosures = ['closed', 'upstream_failed', 'protocol_error', 'lost'] as const
const isRemoteDesktopClosure = (closure: ConsoleClosure): closure is (typeof remoteDesktopClosures)[number] =>
  (remoteDesktopClosures as readonly ConsoleClosure[]).includes(closure)

const unavailableClosures: readonly ConsoleClosure[] = [
  'console_auth_unsupported',
  'protocol_error',
  'limit',
  'remote_target_not_allowed'
]

/** What a person has to answer before the player connects. The caller's dialogs ask it. */
export type ConsolePrompt = {
  /** Tells one question from another. */
  name: string
  title: string
  description?: string
  actions: StateViewAction[]
  /** The computer asked over the open connection, which waits for the answer. The player adds Cancel. */
  live?: boolean
}

export type ConsolePlayerProps = {
  /** Shows the guest's Remote Desktop instead of the machine's VNC console. Mount another player to change it. */
  remoteDesktop?: RemoteDesktopOptions
  /** Shows a terminal instead of a screen. Mount another player to change it. */
  terminal?: boolean
  /** Tells the caller which session is open, or null, for what it offers beside the screen. */
  onSession?: (session: ConsoleSession | null) => void
  /** Counts how often something beside the player asked for a connection. Another number opens one that is closed. */
  connectRequest?: number
  /** Signs in over the session's socket before a VNC screen or a terminal starts. */
  signIn?: SessionSignIn
  /** A sign-in over the socket is under way, so an attempt that takes long does not start over. */
  signingIn?: boolean
  /** Whether the player may open another session by itself after a connection that was lost. It does when left out. */
  mayReconnect?: () => boolean
  /** The screen or the terminal opened, also after a reconnect. `signInChecked` is what the screen said about it. */
  onOpened?: (signInChecked?: boolean) => void
  /** What the toolbar says about the connection. */
  badge?: ReactNode
  /** Takes the screen's place until it is null again. The player mints nothing meanwhile and then starts over. */
  prompt?: ConsolePrompt | null
  /** What else a console offers that did not open or has closed. */
  fallbackAction?: StateViewAction
  /** The choice between the machine's screens, for the toolbar. */
  switcher?: ReactNode
  /** The person closed the console, or gave up a connection in progress. */
  onDisconnect?: () => void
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
  /** Where the viewer can see and cancel what holds the console. Omit it for someone who has no such page. */
  automationHref?: Route
  /** Cancels what holds the console, for someone who needs it but has no such page. */
  onStopAutomation?: () => Promise<void>
  /** The machine's icon key. Its emblem keeps a person company while there is no picture. */
  icon?: string | null
  /** The guest's keyboard layout, for the text the on-screen keyboard types. */
  keyboardLayout?: VirtualMachineKeyboardLayout
  /** The full-page route; omit it on the full page itself. */
  fullPageHref?: Route
  /** `mini` shows only the screen, scaled to fit and filling its parent, for the mini-player. */
  variant?: 'inline' | 'mini'
  /** Moves the console to the mini-player. Omit it where there is none. */
  onPin?: () => void
  /** Tells the caller why the console is closed, or null while it is not. */
  onClosure?: (closure: ConsoleClosure | null) => void
  /** The caller's dialogs. Inside the player they show in fullscreen too. */
  children?: ReactNode
}

/**
 * The console player. It fetches no machine data: the caller supplies a session factory and the state around it.
 * The screen of the session's protocol opens the WebSocket and says why it closed. It speaks of a virtual machine where
 * a `ConsoleTextsContext` around it says nothing else.
 */
export const ConsolePlayer = ({
  createSession,
  remoteDesktop,
  terminal = false,
  onSession,
  connectRequest = 0,
  signIn,
  signingIn = false,
  mayReconnect,
  onOpened,
  badge,
  prompt = null,
  fallbackAction,
  switcher,
  onDisconnect,
  block = null,
  blockDetail,
  blockActions,
  machineRunning,
  clipboard,
  onRefreshClipboard,
  capabilities,
  automation,
  automationHref,
  onStopAutomation,
  icon,
  keyboardLayout = 'us',
  fullPageHref,
  variant = 'inline',
  onPin,
  onClosure,
  children
}: ConsolePlayerProps) => {
  const mini = variant === 'mini'
  const t = useTranslations('virtualMachines.console')
  const texts = useConsoleTexts()
  const failureText = useFailureText()
  /** The session whose computer asked for the sign-in of Remote Desktop and got it. */
  const [signInSentTo, setSignInSentTo] = useState<ConsoleSession | null>(null)
  const stepLimitMs = () => {
    if (remoteDesktop) return remoteDesktopStepLimitMs
    return signIn && signInStepLimitMs
  }
  const {
    phase,
    reconnecting,
    lastSession,
    connect,
    disconnect: endConnection,
    connected,
    closed
  } = useConsoleConnection({
    createSession,
    block: block ?? (prompt && !prompt.live ? 'prompt' : null),
    machineRunning,
    held: signingIn,
    signInSentTo,
    stepLimitMs: stepLimitMs()
  })
  const disconnect = () => {
    endConnection()
    onDisconnect?.()
  }
  const [scaling, setScaling] = useConsoleScaling(remoteDesktop ? 'rdp' : 'vnc')
  const [sound, setSound] = useRemoteDesktopSound()
  const [quality, setQuality] = useConsoleQuality()
  const [clipboardSync, setClipboardSync] = useConsoleClipboardSync(signIn !== undefined)
  const [fontSize, setFontSize] = useTerminalFontSize()
  /** The player's own element while it is fullscreen. */
  const [fullscreenElement, setFullscreenElement] = useState<HTMLElement | null>(null)
  const fullscreen = fullscreenElement !== null
  /** What was last copied in the guest of a Remote Desktop, and the session that can read it. */
  const [copied, setCopied] = useState<{ files: CopiedFile[]; session: ConsoleSession | null } | null>(null)
  const [received, setReceived] = useState<string | null>(null)
  /** What the on-screen keyboard could not type, and the session it was meant for. */
  const [untyped, setUntyped] = useState<{ characters: string; session: ConsoleSession | null } | null>(null)
  /** The person types on the keyboard of a phone, with these modifiers down until the next key. */
  const [typing, setTyping] = useState(false)
  const [heldKeys, setHeldKeys] = useState<readonly ChordModifier[]>([])
  const [panelHost, setPanelHost] = useState<HTMLDivElement | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const screen = useRef<ConsoleScreenHandle>(null)
  const keyboard = useRef<HTMLInputElement>(null)
  /** The screen had the focus when its session ended, so the next one takes it back. */
  const refocus = useRef(false)
  /** The last picture of a screen that went away, until the next one shows. */
  const [held, setHeld] = useState<HeldPicture | null>(null)
  /** The session whose screen showed its first picture. */
  const [paintedSession, setPaintedSession] = useState<ConsoleSession | null>(null)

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
  const { rootClassName, screenClassName } = usePlayerLayout({ mini, fullscreen })
  const keyboardInset = useKeyboardInset(root)

  const typeText = (text: string) => {
    const cap = heldKeys.length > 0 ? characterCap(text) : null
    if (cap) {
      screen.current?.sendChord?.(chordOf(heldKeys, cap))
      setHeldKeys([])
      return
    }
    setUntyped({ characters: screen.current?.sendText?.(text, keyboardLayout) ?? '', session })
  }
  const changeTyping = (next: boolean) => {
    setTyping(next)
    if (next) return
    setUntyped(null)
    setHeldKeys([])
  }
  const toggleFullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await root.current?.requestFullscreen()
    // The button that had the focus is gone with its bar, and the next key is meant for the machine.
    screen.current?.focus()
  }
  const readTraffic = () => {
    const traffic = screen.current?.traffic?.()
    const guest = screen.current?.guestSize()
    return traffic && guest ? { ...traffic, ...guest } : null
  }

  const retryAction: StateViewAction = { label: t('actions.retry'), onClick: connect, retry: true }
  const connectAction: StateViewAction = { label: t('actions.connect'), onClick: connect }
  const reconnectAction: StateViewAction = { label: t('actions.reconnect'), onClick: connect }
  const cancelAction: StateViewAction = { label: t('actions.cancel'), onClick: disconnect }
  const fallbackActions = fallbackAction ? [fallbackAction] : []
  const shownBlock = block ?? (!prompt && phase.kind === 'failed' ? phase.block : null)
  const shownPrompt = shownBlock ? null : prompt
  const shownScreen = session && !shownBlock && (!shownPrompt || shownPrompt.live) ? session : null
  const ownClosedText = (closure: ConsoleClosure) =>
    remoteDesktop && isRemoteDesktopClosure(closure) ? t(`remote.closed.${closure}`) : t(`closed.${closure}`)
  const closedText = (closure: ConsoleClosure) => texts.closed?.(closure) ?? ownClosedText(closure)

  const stateContent = () => {
    if (shownBlock) {
      const own = blockActions?.[shownBlock] ?? []
      return (
        <StatePanel
          mini={mini}
          scope='grid'
          kind={shownBlock === 'stopped' ? 'not-applicable' : 'unavailable'}
          title={t(`state.${starting ? 'starting' : shownBlock}.title`)}
          description={blockDetail}
          actions={[
            ...(shownBlock === 'session-limit' ? [retryAction] : []),
            ...own,
            ...(shownBlock === 'stopped' ? [] : fallbackActions)
          ]}
        />
      )
    }
    if (shownPrompt) {
      return (
        <StatePanel
          mini={mini}
          scope='grid'
          kind='not-applicable'
          title={shownPrompt.title}
          description={shownPrompt.description}
          actions={shownPrompt.live ? [...shownPrompt.actions, cancelAction] : shownPrompt.actions}
        />
      )
    }
    if (phase.kind === 'failed') {
      return (
        <StatePanel
          mini={mini}
          scope='grid'
          kind='error'
          title={texts.failed ?? (remoteDesktop ? t('remote.state.failed') : t('state.failed.title'))}
          description={failureText.message(phase.error)}
          actions={[retryAction, ...fallbackActions]}
        />
      )
    }
    if (phase.kind === 'closed') {
      return (
        <StatePanel
          mini={mini}
          scope='grid'
          kind={unavailableClosures.includes(phase.closure) ? 'unavailable' : 'not-applicable'}
          title={closedText(phase.closure)}
          actions={closureOffersReconnect(phase.closure) ? [reconnectAction, ...fallbackActions] : fallbackActions}
        />
      )
    }
    if (phase.kind === 'disconnected') {
      return (
        <StatePanel
          mini={mini}
          scope='grid'
          kind='not-applicable'
          title={texts.disconnected ?? (remoteDesktop ? t('remote.state.disconnected') : t('state.disconnected.title'))}
          actions={[connectAction, ...fallbackActions]}
        />
      )
    }
    return null
  }

  const connecting =
    !shownBlock && !shownPrompt && (reconnecting !== null || phase.kind === 'minting' || phase.kind === 'connecting')
  const starting = useLingering(
    shownBlock === 'stopped' && (blockActions?.stopped?.some(action => action.pending) ?? false),
    startLingersMs
  )
  const painted = session !== null && paintedSession === session
  const mood = consoleMood({ block: shownBlock, prompted: shownPrompt !== null, phase, starting, painted })
  /** From a machine that is off to the first picture after it started. */
  const [booting, setBooting] = useState(false)
  const [stoppingAutomation, startStoppingAutomation] = useTransition()
  if (booting ? painted : mood === 'asleep') setBooting(!booting)
  const waiting = booting && phase.kind === 'connected' && !shownBlock && !shownPrompt

  const connectedSession = phase.kind === 'connected' ? phase.session : null
  useEffect(() => {
    if (!connectedSession || painted) return
    const timer = window.setTimeout(
      () => setPaintedSession(connectedSession),
      booting ? bootingScreenMs : blackScreenMs
    )
    return () => window.clearTimeout(timer)
  }, [connectedSession, painted, booting])

  const connectingTitle = () => {
    const own = reconnecting ? texts.reconnecting : texts.connecting
    if (own) return own
    if (remoteDesktop) return reconnecting ? t('remote.state.reconnecting') : t('remote.state.connecting')
    return reconnecting ? t('state.reconnecting.title') : t('state.connecting.title')
  }
  const connectingContent = () => {
    if (waiting) {
      return (
        <StatePanel
          mini={mini}
          scope='grid'
          kind='loading'
          title={t('state.waiting.title')}
          actions={[{ label: t('actions.showScreen'), onClick: () => setPaintedSession(session) }]}
        />
      )
    }
    if (!connecting) return null
    return (
      <StatePanel
        mini={mini}
        scope='grid'
        kind='loading'
        title={connectingTitle()}
        description={reconnecting?.closure ? closedText(reconnecting.closure) : undefined}
        actions={
          reconnecting
            ? [{ label: t('actions.reconnectNow'), onClick: connect }, cancelAction, ...fallbackActions]
            : [cancelAction]
        }
      />
    )
  }
  // One name per thing the screen can say, so an attempt that moves on a step does not play a transition.
  const stageState = () => {
    if (shownBlock) return starting ? 'starting' : shownBlock
    if (shownPrompt) return `prompt-${shownPrompt.name}`
    if (phase.kind === 'closed') return phase.closure
    if (waiting) return 'waiting'
    if (connecting) return reconnecting ? 'reconnecting' : 'connecting'
    return phase.kind
  }
  const automationAction = () => {
    if (automationHref)
      return (
        <Button
          asChild
          size='sm'
          variant='secondary'
        >
          <Link
            href={automationHref}
            onClick={() => {
              // The console stays mounted on its machine's page, and in fullscreen it would cover what the link opens.
              if (document.fullscreenElement) void document.exitFullscreen()
            }}
          >
            {t('automation.viewRuns')}
          </Link>
        </Button>
      )
    if (!onStopAutomation) return undefined
    return (
      <Button
        size='sm'
        variant='secondary'
        disabled={stoppingAutomation}
        onClick={() => startStoppingAutomation(onStopAutomation)}
      >
        {t('automation.stop')}
      </Button>
    )
  }
  const notices: { key: string; text: string; action?: ReactNode }[] = []
  if (automation?.active)
    notices.push({
      key: 'automation',
      text: inputBlocked ? t('automation.blocked') : t('automation.active'),
      action: automationAction()
    })
  if (
    !remoteDesktop &&
    pointerSession?.pointer === 'relative-only' &&
    pointerSession.capabilities.control &&
    !fullscreen
  )
    notices.push({ key: 'pointer', text: t('relativePointer') })
  if (untyped?.characters && untyped.session === session)
    notices.push({ key: 'untyped', text: t('untyped', { characters: untyped.characters }) })

  const phaseName = () => {
    if (shownBlock) return 'blocked'
    return shownPrompt ? 'prompt' : phase.kind
  }
  const closure = phase.kind === 'closed' && !shownBlock && !shownPrompt ? phase.closure : null
  /** Someone who may no longer see the console does not keep its last picture either. */
  const withdrawn =
    (closure !== null && !closureOffersReconnect(closure)) || (phase.kind === 'failed' && isAccessRefusal(phase.error))
  const reportClosure = useEffectEvent((value: ConsoleClosure | null) => onClosure?.(value))
  useEffect(() => reportClosure(closure), [closure])
  const reportSession = useEffectEvent((value: ConsoleSession | null) => onSession?.(value))
  const openSession = shownBlock || shownPrompt ? null : connectedSession
  useEffect(() => reportSession(openSession), [openSession])
  useEffect(() => () => reportSession(null), [])

  const answeredRequest = useRef(connectRequest)
  const openClosed = useEffectEvent(() => {
    if (phase.kind === 'closed' || phase.kind === 'disconnected' || phase.kind === 'failed') connect()
  })
  useEffect(() => {
    if (answeredRequest.current === connectRequest) return
    answeredRequest.current = connectRequest
    openClosed()
  }, [connectRequest])

  const Screen = consoleScreens[session?.protocol ?? 'vnc']
  const toolbar = useRef<HTMLDivElement>(null)
  const topBar = useContext(ViewerTopBar)
  /** The screen takes every key while it has the focus, so the way out leads to its controls. */
  const focusToolbar = () => {
    const controls = 'button:not(:disabled)'
    const button =
      toolbar.current?.querySelector<HTMLElement>(controls) ?? topBar?.tools?.querySelector<HTMLElement>(controls)
    if (button) button.focus()
    // The mini-player has no toolbar.
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
  const sendGuestClipboard = async () => {
    try {
      await screen.current?.sendClipboard?.()
    } catch (error) {
      failureText.toast(t('remote.clipboardFailed'), error)
    }
    screen.current?.focus()
  }
  const inUse = phase.kind === 'connected' && !shownBlock && !shownPrompt
  const toolbarFrame: ConsoleToolbarFrameProps = {
    connected: inUse,
    fullscreen,
    panelHost,
    fullPageHref,
    onPin,
    onToggleFullscreen: () => void toggleFullscreen(),
    onDisconnect: disconnect,
    switcher
  }

  const toolbarContent = () => {
    if (terminal)
      return (
        <TerminalToolbar
          {...toolbarFrame}
          fontSize={fontSize}
          onFontSize={setFontSize}
          selection={() => screen.current?.selection?.() ?? ''}
          onPaste={text => {
            screen.current?.pasteClipboard?.(text)
            screen.current?.focus()
          }}
          badge={badge}
        />
      )
    if (remoteDesktop)
      return (
        <RdpToolbar
          key={session?.url}
          {...toolbarFrame}
          onKeyboard={() => screen.current?.openKeyboard?.()}
          sound={sound}
          onSound={setSound}
          scaling={effectiveScaling}
          onScaling={setScaling}
          resizeDisabled={resizeDisabled}
          onCtrlAltDel={() => {
            screen.current?.sendCtrlAltDel?.()
            screen.current?.focus()
          }}
          onWindowsKey={() => {
            screen.current?.sendWindowsKey?.()
            screen.current?.focus()
          }}
          onSendClipboard={() => void sendGuestClipboard()}
          files={{
            copied: copied?.session === session ? copied.files : [],
            onOffer: async files => screen.current?.offerFiles?.(files)
          }}
        />
      )
    return (
      <ConsoleToolbar
        {...toolbarFrame}
        viewOnly={viewOnly}
        control={session?.capabilities.control ?? capabilities.control}
        clipboardCapability={session?.capabilities.clipboard ?? capabilities.clipboard}
        clipboardInfo={clipboard}
        clipboardReceived={received}
        clipboardSync={clipboardSync}
        quality={quality}
        scaling={effectiveScaling}
        resizeDisabled={resizeDisabled}
        onSendChord={chord => screen.current?.sendChord?.(chord)}
        onSendClipboard={text => screen.current?.pasteClipboard?.(text)}
        onClipboardSync={setClipboardSync}
        onRefreshClipboard={onRefreshClipboard}
        onQuality={setQuality}
        onScaling={setScaling}
        onReading={readTraffic}
        onKeyboard={() => keyboard.current?.focus()}
        badge={badge}
      />
    )
  }

  return (
    <PortalContainerContext value={fullscreenElement ?? undefined}>
      <div
        ref={root}
        role='region'
        aria-label={texts.label ?? t('label')}
        data-slot='console-player'
        data-state={phaseName()}
        data-fullscreen={fullscreen || undefined}
        className={rootClassName}
        // Above the keyboard of a phone, which would cover the lower half of the screen.
        style={keyboardInset > 0 ? { paddingBottom: keyboardInset } : undefined}
      >
        {mini ? null : (
          <div
            ref={toolbar}
            className='contents'
          >
            {toolbarContent()}
          </div>
        )}
        {mini && inputBlocked ? (
          <p
            role='status'
            className='truncate bg-surface-band px-2 py-1 text-center text-xs text-foreground-muted'
          >
            {t('automation.mini')}
          </p>
        ) : null}
        {mini ? null : (
          <DiffuseTransition state={notices.map(notice => notice.key).join(' ')}>
            {notices.map(({ key, text, action }) => (
              <Notice
                key={key}
                className='rounded-none border-x-0'
                description={text}
                actions={action}
              />
            ))}
          </DiffuseTransition>
        )}
        <div
          ref={setPanelHost}
          data-slot='console-frame'
          className={screenClassName}
        >
          {shownScreen ? (
            <Screen
              key={shownScreen.url}
              handle={screen}
              url={shownScreen.url}
              viewOnly={viewOnly}
              scaling={effectiveScaling}
              quality={quality}
              syncClipboard={clipboardSync && shownScreen.capabilities.clipboard && clipboard.state !== 'unavailable'}
              remoteDesktop={
                remoteDesktop && {
                  ...remoteDesktop,
                  credentials: () => {
                    const credentials = remoteDesktop.credentials()
                    if (credentials) setSignInSentTo(shownScreen)
                    return credentials
                  }
                }
              }
              signIn={signIn}
              terminal={terminal ? { fontSize: mini ? miniTerminalFontSize : fontSize, keys: !mini } : undefined}
              touchKeyboard={{
                onText: typeText,
                onKey: pressed => screen.current?.tapKey?.(pressed),
                onOpen: changeTyping
              }}
              sound={sound}
              onConnected={signInChecked => {
                connected()
                onOpened?.(signInChecked)
                if (refocus.current && document.activeElement === document.body) screen.current?.focus()
                refocus.current = false
              }}
              onPainted={picture => {
                // It is there already when the person did not wait for it.
                if (picture && !painted) setHeld(picture)
                setPaintedSession(session)
              }}
              onClosed={({ reason, focused, picture }) => {
                if (focused) refocus.current = true
                if (picture) setHeld(picture)
                closed(reason, mayReconnect?.() ?? true)
              }}
              onTaken={setHeld}
              onClipboard={setReceived}
              onCopiedFiles={files => setCopied({ files, session })}
              onLeave={focusToolbar}
            />
          ) : null}
          <ScreenStage
            mood={mood}
            state={stageState()}
            picture={withdrawn ? null : held}
            emblem={mini ? null : icon}
            onOpened={() => setHeld(null)}
          >
            {stateContent() ?? connectingContent()}
          </ScreenStage>
          {remoteDesktop || terminal ? null : (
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
                if (input.value) typeText(input.value)
                input.value = ''
              }}
              onFocus={() => changeTyping(true)}
              onBlur={() => changeTyping(false)}
              onKeyDown={event => {
                const keysym = touchKeysyms[event.key]
                if (keysym === undefined) return
                event.preventDefault()
                screen.current?.tapKey?.({ keysym, code: event.key })
              }}
            />
          )}
        </div>
        {typing && !mini && inUse ? (
          <ConsoleKeyBar
            held={heldKeys}
            onHeld={setHeldKeys}
            onSend={chord => screen.current?.sendChord?.(chord)}
          />
        ) : null}
        {children}
      </div>
    </PortalContainerContext>
  )
}

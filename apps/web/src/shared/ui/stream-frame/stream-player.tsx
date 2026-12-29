'use client'

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { PortalContainerContext } from '@/components/ui/portal-container'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { useFailureText } from '@/hooks/use-failure-text'
import { scheduleReconnect } from '@/lib/reconnect'
import { consoleMood } from '@/shared/ui/console-player/console-mood'
import {
  closureOffersReconnect,
  type ConsoleClosure,
  type ConsoleSession
} from '@/shared/ui/console-player/console-session'
import { clipboardFollows } from '@/shared/ui/console-player/rdp-browser'
import { useConsoleConnection } from '@/shared/ui/console-player/use-console-connection'
import { useKeyboardInset } from '@/shared/ui/console-player/use-keyboard-inset'
import { usePlayerLayout } from '@/shared/ui/console-player/use-player-layout'
import { ScreenStage } from '@/shared/ui/screen-stage/screen-stage'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'
import { StreamFrame, type StreamFrameHandle } from './stream-frame'
import {
  useStreamClipboard,
  useStreamClipboardSend,
  useStreamQuality,
  useStreamSize,
  useStreamSound,
  useStreamVolume
} from './stream-preferences'
import { streamEncoder, streamQualitySettings, type StreamQuality, type StreamSettings } from './stream-quality'
import { fixedStreamSize, phoneStreamSize } from './stream-size'
import { StreamToolbar } from './stream-toolbar'
import {
  closeReasonOf,
  openWorkspaceStream,
  streamEndingOf,
  streamNumber,
  streamRefusalOf,
  takeTicket
} from './workspace-stream'
import type { MessageFromStream, StreamStatistics } from './stream-messages'
import type { WorkspaceScreenProps } from './types'

/**
 * How long the player waits before it asks for another stream while the page of the last ones did not load. An unused
 * ticket counts as an open screen for a minute.
 */
const unreachableRetryMs = 45_000
/** How long the screen may stay without a picture before it shows as it is. */
const firstPictureMs = 20_000
/** The size a workspace has in the mini-player when it had none on its page. */
const usualSize = { width: 1280, height: 720 }

/** How long the room on the page must keep its size before the container's screen takes it. */
const settledMs = 300

/**
 * Shows the screen of a workspace: a stream for each connection, the frame it plays in and the controls around it. It
 * connects and reconnects as the console of a virtual machine does.
 */
export const StreamPlayer = ({
  workspaceId,
  name,
  canControl,
  running,
  usedByWorkflow = false,
  workflowsHref,
  onEnded,
  fullPageHref,
  variant = 'inline',
  onPin,
  onClosure
}: WorkspaceScreenProps & {
  /** `mini` shows only the screen, for the mini-player. */
  variant?: 'inline' | 'mini'
  /** Moves the screen to the mini-player. Omit it where there is none. */
  onPin?: () => void
  /** Tells the caller why the screen is closed, or null while it is not. */
  onClosure?: (closure: ConsoleClosure | null) => void
}) => {
  const mini = variant === 'mini'
  const t = useTranslations('containerScreen')
  const failureText = useFailureText()
  const encoder = useRef<StreamSettings['encoder']>('h264enc')
  const createSession = useCallback(
    async (signal: AbortSignal) => {
      const [session, supported] = await Promise.all([openWorkspaceStream(workspaceId, signal), streamEncoder()])
      encoder.current = supported
      return session
    },
    [workspaceId]
  )
  const { phase, reconnecting, lastSession, connect, disconnect, connected, closed } = useConsoleConnection({
    createSession,
    block: running ? null : 'stopped',
    machineRunning: running
  })
  // The phase outlives a stream that ended because the workspace no longer runs.
  const session = running && (phase.kind === 'connecting' || phase.kind === 'connected') ? phase.session : null
  const control = session?.capabilities.control ?? canControl
  // Until a stream says otherwise, the workspace has all of them, as most do.
  const latest = session ?? lastSession
  const offersClipboard = control && (latest?.capabilities.clipboard ?? true)

  const root = useRef<HTMLDivElement>(null)
  const frame = useRef<StreamFrameHandle>(null)
  const statistics = useRef<StreamStatistics | null>(null)
  /** The size of the workspace's screen on its page. The mini-player shows that one scaled down. */
  const pageSize = useRef(usualSize)
  const [paintedSession, setPaintedSession] = useState<ConsoleSession | null>(null)
  /** How many frames in a row did not load. */
  const [misses, setMisses] = useState(0)
  const [received, setReceived] = useState<string | null>(null)
  const [rejected, setRejected] = useState(false)
  const [fullscreenElement, setFullscreenElement] = useState<HTMLElement | null>(null)
  const fullscreen = fullscreenElement !== null
  const [panelHost, setPanelHost] = useState<HTMLDivElement | null>(null)
  const desktop = useDesktopViewport() === true
  const { rootClassName, screenClassName } = usePlayerLayout({ mini, fullscreen })
  const keyboardInset = useKeyboardInset(root)
  const [quality, setQuality] = useStreamQuality()
  const [size, setSize] = useStreamSize()
  const [sound, setSound] = useStreamSound()
  const [volume, setVolume] = useStreamVolume()
  const [copies, setCopies] = useStreamClipboard()
  const [sends, setSends] = useStreamClipboardSend()
  const [clipboardReadable, setClipboardReadable] = useState(false)
  /** The text that last went from one clipboard to the other by itself, so that it does not go again. */
  const followed = useRef<string | null>(null)

  useEffect(() => {
    const onChange = () => setFullscreenElement(document.fullscreenElement === root.current ? root.current : null)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(() => {
    let current = true
    void clipboardFollows().then(follows => {
      if (current) setClipboardReadable(follows)
    })
    return () => {
      current = false
    }
  }, [])

  const painted = session !== null && paintedSession === session
  const waiting = phase.kind === 'connected' && !painted
  useEffect(() => {
    if (!waiting) return
    const timer = window.setTimeout(() => setPaintedSession(session), firstPictureMs)
    return () => window.clearTimeout(timer)
  }, [waiting, session])

  const settingsFor = (chosen: StreamQuality): StreamSettings => ({
    ...streamQualitySettings[chosen],
    encoder: encoder.current
  })
  /** The size the container's screen has now, or null while it follows the frame by itself. */
  const heldSize = () => {
    const fixed = fixedStreamSize(size)
    if (fixed) return fixed
    // The frame of the mini-player is far smaller than a desktop, which would otherwise take its size.
    if (mini) return pageSize.current
    const room = desktop ? null : frame.current?.size()
    return room ? phoneStreamSize(room) : null
  }
  const postSize = () => {
    // An account that only watches changes nothing for the others at the screen.
    if (control || mini) frame.current?.post({ type: 'resolution', ...(heldSize() ?? { width: null, height: null }) })
  }
  const sizeChanged = useEffectEvent(postSize)
  useEffect(() => sizeChanged(), [mini, size, desktop])

  // A phone turns, and its frame with it. The keyboard over it is no new shape.
  const covered = keyboardInset > 0
  useEffect(() => {
    if (!panelHost || mini || desktop || covered || typeof ResizeObserver === 'undefined') return
    let timer: number | undefined
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => sizeChanged(), settledMs)
    })
    observer.observe(panelHost)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
    }
  }, [panelHost, mini, desktop, covered])

  const start = () => {
    const ticket = session && takeTicket(session)
    // The frame loaded once more, as it does when it moves to the mini-player, and the ticket is used up.
    if (!ticket) {
      closed('')
      return
    }
    setMisses(0)
    statistics.current = null
    followed.current = null
    connected()
    frame.current?.post({
      type: 'open',
      ticket,
      options: { ...settingsFor(quality), volume: volume / 100, muted: !sound }
    })
    if (heldSize()) postSize()
  }
  const takeClipboard = (text: string) => {
    if (!offersClipboard) return
    setReceived(text)
    // A browser that wants a click for it says no. The text is in the panel then too.
    if (copies)
      navigator.clipboard
        ?.writeText(text)
        .then(() => {
          followed.current = text
        })
        .catch(() => undefined)
  }
  const sendClipboard = (text: string) => {
    setRejected(false)
    frame.current?.post({ type: 'clipboard', text })
  }
  const sendWithFocus = async () => {
    if (!offersClipboard || !sends || !clipboardReadable) return
    try {
      const text = await navigator.clipboard.readText()
      // The same text again would replace what the container copied since.
      if (!text || text === followed.current) return
      followed.current = text
      sendClipboard(text)
    } catch {
      // The person said no, or left the page.
    }
  }
  const hear = (message: MessageFromStream) => {
    if (message.type === 'ready') start()
    else if (message.type === 'connected') setPaintedSession(session)
    else if (message.type === 'focused') void sendWithFocus()
    else if (message.type === 'stats') statistics.current = message
    else if (message.type === 'clipboard') takeClipboard(message.text)
    else if (message.type === 'clipboard_rejected') setRejected(true)
    else {
      closed(closeReasonOf(message.reason))
      onEnded?.(message.reason)
    }
  }

  const miss = () => {
    setMisses(misses + 1)
    // Once can be a slow network.
    if (misses === 0) closed('')
    else disconnect()
  }
  const unreachable = misses > 0 && phase.kind !== 'failed' && phase.kind !== 'closed'
  const givenUp = unreachable && phase.kind === 'disconnected'
  const retry = useEffectEvent(connect)
  // It also comes back at once with the tab.
  useEffect(() => (givenUp ? scheduleReconnect(unreachableRetryMs, () => retry()) : undefined), [givenUp])

  const leave = () => {
    setMisses(0)
    disconnect()
  }
  const startOver = () => {
    setMisses(0)
    connect()
  }
  const toggleFullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await root.current?.requestFullscreen()
    // The button that had the focus is gone with its bar, and the next key is meant for the container.
    frame.current?.focus()
  }

  const retryAction: StateViewAction = { label: t('actions.retry'), onClick: startOver, retry: true }
  const reconnectAction: StateViewAction = { label: t('actions.reconnect'), onClick: startOver }
  const cancelAction: StateViewAction = { label: t('actions.cancel'), onClick: leave }
  const closure = running && phase.kind === 'closed' ? phase.closure : null
  const refusal = phase.kind === 'failed' ? streamRefusalOf(phase.error) : null
  const stopped = !running || refusal === 'not-running'

  /** What stands in the screen's place, with a name for each thing it can say, or null for the picture. */
  const state = (): { name: string; view: Omit<React.ComponentProps<typeof StateView>, 'scope' | 'icon'> } | null => {
    if (stopped)
      return {
        name: 'not-running',
        view: {
          kind: 'not-applicable',
          title: t('refusal.not-running'),
          actions: running ? [reconnectAction] : undefined
        }
      }
    if (unreachable)
      return {
        name: 'unreachable',
        view: { kind: 'unavailable', title: t('unreachable'), actions: [retryAction] }
      }
    if (phase.kind === 'failed')
      return {
        name: refusal ?? 'failed',
        view: {
          kind: refusal ? 'unavailable' : 'error',
          title: refusal ? t(`refusal.${refusal}`) : t('state.failed'),
          description: refusal ? undefined : failureText.message(phase.error),
          actions: refusal === 'no-access' ? undefined : [retryAction]
        }
      }
    if (phase.kind === 'closed')
      return {
        name: phase.closure,
        view: {
          kind: closureOffersReconnect(phase.closure) ? 'not-applicable' : 'unavailable',
          title: t(`ended.${streamEndingOf(phase.closure)}`),
          actions: closureOffersReconnect(phase.closure) ? [reconnectAction] : undefined
        }
      }
    if (phase.kind === 'disconnected')
      return {
        name: 'disconnected',
        view: { kind: 'not-applicable', title: t('state.disconnected'), actions: [reconnectAction] }
      }
    if (waiting)
      return {
        name: 'waiting',
        view: {
          kind: 'loading',
          title: t('state.waiting'),
          actions: [{ label: t('actions.showScreen'), onClick: () => setPaintedSession(session) }]
        }
      }
    if (reconnecting)
      return {
        name: 'reconnecting',
        view: {
          kind: 'loading',
          title: t('state.reconnecting'),
          description: reconnecting.closure ? t(`ended.${streamEndingOf(reconnecting.closure)}`) : undefined,
          actions: [{ label: t('actions.reconnectNow'), onClick: connect }, cancelAction]
        }
      }
    return phase.kind === 'connected'
      ? null
      : { name: 'connecting', view: { kind: 'loading', title: t('state.connecting'), actions: [cancelAction] } }
  }
  const shown = state()

  const reportClosure = useEffectEvent((value: ConsoleClosure | null) => onClosure?.(value))
  useEffect(() => reportClosure(closure), [closure])

  return (
    <PortalContainerContext value={fullscreenElement ?? undefined}>
      <div
        ref={root}
        role='region'
        aria-label={t('label', { name })}
        data-slot='stream-player'
        data-state={shown?.name ?? 'live'}
        className={rootClassName}
        // Above the keyboard of a phone, which would cover the lower half of the screen.
        style={covered ? { paddingBottom: keyboardInset } : undefined}
      >
        {mini ? null : (
          <StreamToolbar
            connected={session !== null && phase.kind === 'connected'}
            fullscreen={fullscreen}
            panelHost={panelHost}
            fullPageHref={fullPageHref}
            onPin={
              onPin &&
              (() => {
                const room = frame.current?.size()
                if (room && room.width >= 320 && room.height >= 200) pageSize.current = room
                onPin()
              })
            }
            onToggleFullscreen={() => void toggleFullscreen()}
            onDisconnect={leave}
            control={control}
            clipboard={
              offersClipboard
                ? {
                    received,
                    rejected,
                    copies,
                    onCopies: setCopies,
                    sends: clipboardReadable ? sends : null,
                    onSends: on => {
                      setSends(on)
                      // Has the browser ask for its permission now, and not later over the screen.
                      if (on) navigator.clipboard.readText().catch(() => undefined)
                    },
                    onSend: sendClipboard
                  }
                : null
            }
            picture={{
              quality,
              onQuality: next => {
                setQuality(next)
                frame.current?.post({ type: 'settings', ...settingsFor(next) })
              },
              size: control ? size : null,
              onSize: setSize,
              sound,
              onSound: on => {
                setSound(on)
                frame.current?.post({ type: 'mute', value: !on })
              },
              volume,
              onVolume: next => {
                setVolume(next)
                frame.current?.post({ type: 'volume', value: next / 100 })
              },
              read: () => (phase.kind === 'connected' ? statistics.current : null)
            }}
            onKeyboard={() => {
              frame.current?.focus()
              frame.current?.post({ type: 'keyboard' })
            }}
          />
        )}
        {usedByWorkflow && !mini ? (
          <Notice
            className='rounded-none border-x-0'
            description={t(control ? 'workflow.blocked' : 'workflow.active')}
            actions={
              workflowsHref ? (
                <Button
                  asChild
                  size='sm'
                  variant='secondary'
                >
                  <Link
                    href={workflowsHref}
                    onClick={() => {
                      // In fullscreen the screen would cover what the link opens.
                      if (document.fullscreenElement) void document.exitFullscreen()
                    }}
                  >
                    {t('workflow.viewRuns')}
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : null}
        <div
          ref={setPanelHost}
          className={screenClassName}
        >
          {session ? (
            <StreamFrame
              key={streamNumber(session)}
              handle={frame}
              url={session.url}
              title={t('frame', { name })}
              onMessage={hear}
              onUnreachable={miss}
            />
          ) : null}
          <ScreenStage
            mood={
              unreachable && !stopped
                ? 'lost'
                : consoleMood({ block: stopped ? 'stopped' : null, phase, starting: false, painted })
            }
            state={shown?.name ?? 'live'}
            emblem={mini ? null : 'docker'}
          >
            {shown ? (
              <StateView
                {...shown.view}
                {...(mini && { description: undefined, detail: undefined, className: 'px-2 py-2' })}
                scope='grid'
                icon={null}
              />
            ) : null}
          </ScreenStage>
        </div>
      </div>
    </PortalContainerContext>
  )
}

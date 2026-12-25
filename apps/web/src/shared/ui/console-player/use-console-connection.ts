'use client'

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { backoffMs, scheduleReconnect } from '@/lib/reconnect'
import {
  closureReconnects,
  consoleBlockFromError,
  consoleClosureOf,
  isPassingMintFailure,
  type ConsoleBlockKind,
  type ConsoleClosure,
  type ConsoleSession,
  type ConsoleSessionFactory
} from './console-session'

const firstPauseMs = 500
const maxPauseMs = 5_000
/** Spreads the consoles that one restart closed together. */
const jitter = 0.2
/** A console that lasted this long was a good connection, so the pauses start over. */
const stableAfterMs = 5_000
/**
 * How long a mint, and then its socket, may take before the player starts over. The orchestrator itself gives up on a
 * machine's console after 10 seconds.
 */
const defaultStepLimitMs = 15_000

/** The player opens another session by itself. `closure` is why the last one ended, or null when none opened. */
type Reconnecting = { kind: 'reconnecting'; closure: ConsoleClosure | null }

export type ConsolePhase =
  | { kind: 'minting'; after: Reconnecting | null }
  | { kind: 'connecting'; session: ConsoleSession; after: Reconnecting | null }
  | { kind: 'connected'; session: ConsoleSession }
  | Reconnecting
  | { kind: 'closed'; closure: ConsoleClosure }
  | { kind: 'failed'; block: ConsoleBlockKind | null; error: unknown }
  | { kind: 'disconnected' }

/** The reconnect a phase belongs to, or null for a first open and a connect the user asked for. */
const reconnectOf = (phase: ConsolePhase): Reconnecting | null => {
  if (phase.kind === 'reconnecting') return phase
  return phase.kind === 'minting' || phase.kind === 'connecting' ? phase.after : null
}

/** The console said its machine is off, whatever the page last heard of it. */
const machineIsOff = (phase: ConsolePhase) =>
  (phase.kind === 'closed' && phase.closure === 'machine_stopped') ||
  (phase.kind === 'failed' && phase.block === 'stopped')

/**
 * The console's connection: mints a session, follows its socket and, after a passing failure, mints again with growing
 * pauses for as long as the console is open. An attempt that hangs starts over: after `stepLimitMs`, or at once when
 * the network returns or the tab becomes visible.
 *
 * After its machine stopped, it asks for a new session while the page reads the machine as running. The orchestrator
 * refuses until the machine really runs, so a stop and start too quick for the page to see reconnects too.
 */
export const useConsoleConnection = ({
  createSession,
  block,
  machineRunning,
  held = false,
  signInSentTo = null,
  stepLimitMs = defaultStepLimitMs
}: {
  createSession: ConsoleSessionFactory
  /** Why nothing may connect now. `prompt`: a person has to answer something first. */
  block: ConsoleBlockKind | 'prompt' | null
  machineRunning: boolean
  /** A person is signing in over the socket of this attempt. It takes as long as it takes, and does not start over. */
  held?: boolean
  /**
   * The session that the computer may have a sign-in from already. A second one could lock the account, so an attempt
   * with it is given up when it hangs, and nothing but the person starts it over before it opened.
   */
  signInSentTo?: ConsoleSession | null
  /** How long a step may take, for a screen that takes longer to open. */
  stepLimitMs?: number
}) => {
  const [phase, setPhase] = useState<ConsolePhase>({ kind: 'minting', after: null })
  /** The last session minted. The player reads the pointer mode from it while it reconnects. */
  const [lastSession, setLastSession] = useState<ConsoleSession | null>(null)
  const attempt = useRef<AbortController | null>(null)
  const failures = useRef(0)
  const connectedAt = useRef<number | null>(null)

  const begin = useCallback(() => {
    attempt.current?.abort()
    const controller = new AbortController()
    attempt.current = controller
    createSession(controller.signal).then(
      session => {
        if (controller.signal.aborted) return
        setLastSession(session)
        setPhase(current => ({ kind: 'connecting', session, after: reconnectOf(current) }))
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        const refused = consoleBlockFromError(error)
        setPhase(current => {
          const automatic = current.kind !== 'minting' || current.after !== null
          // The orchestrator counts the sessions of a dropped connection for up to a minute.
          const passes = refused === 'session-limit' ? automatic : !refused && isPassingMintFailure(error)
          if (!passes) return { kind: 'failed', block: refused, error }
          const closure = current.kind === 'closed' ? current.closure : (reconnectOf(current)?.closure ?? null)
          return { kind: 'reconnecting', closure }
        })
      }
    )
  }, [createSession])
  const beginEvent = useEffectEvent(begin)
  const retryEvent = useEffectEvent(() => {
    // Leaves the socket of an attempt that hangs. The other phases stay on screen until the new attempt gets further.
    setPhase(current =>
      current.kind === 'minting' || current.kind === 'connecting'
        ? { kind: 'minting', after: current.after ?? { kind: 'reconnecting', closure: null } }
        : current
    )
    begin()
  })

  // A block that clears starts over from minting, not from whatever the console showed before it.
  const [shownBlock, setShownBlock] = useState(block)
  if (block !== shownBlock) {
    setShownBlock(block)
    if (!block) setPhase({ kind: 'minting', after: null })
  }

  useEffect(() => {
    if (block) return
    beginEvent()
    return () => attempt.current?.abort()
  }, [block])

  const signInSent = phase.kind === 'connecting' && phase.session === signInSentTo
  const attempting = !block && !held && !signInSent && (phase.kind === 'minting' || phase.kind === 'connecting')
  const retries = !block && (phase.kind === 'reconnecting' || (machineRunning && machineIsOff(phase)))
  // An attempt that gets anywhere, or fails, sets a new phase, which starts this over.
  useEffect(() => {
    if (!attempting && !retries) return
    let cancel: () => void
    const retryAfter = (ms: number) => {
      cancel = scheduleReconnect(ms, () => {
        retryEvent()
        retryAfter(stepLimitMs)
      })
    }
    if (attempting) retryAfter(stepLimitMs)
    else {
      retryAfter(backoffMs(failures.current, firstPauseMs, maxPauseMs) * (1 + Math.random() * jitter))
      failures.current += 1
    }
    return () => cancel()
  }, [attempting, retries, phase, stepLimitMs])

  const waitsForSignIn = !block && signInSent
  useEffect(() => {
    if (!waitsForSignIn) return
    const timer = window.setTimeout(
      () => setPhase(current => (current.kind === 'connecting' ? { kind: 'closed', closure: 'lost' } : current)),
      stepLimitMs
    )
    return () => window.clearTimeout(timer)
  }, [waitsForSignIn, stepLimitMs])

  return {
    phase,
    reconnecting: reconnectOf(phase),
    lastSession,
    connect: () => {
      failures.current = 0
      setPhase({ kind: 'minting', after: null })
      begin()
    },
    /** Also ends a mint in flight, so it cannot connect once it resolves. */
    disconnect: () => {
      attempt.current?.abort()
      setPhase({ kind: 'disconnected' })
    },
    connected: () => {
      connectedAt.current = Date.now()
      setPhase(current => (current.kind === 'connecting' ? { kind: 'connected', session: current.session } : current))
    },
    /** With `reconnects` false, only the person opens another session, whatever ended this one. */
    closed: (reason: string, reconnects = true) => {
      if (connectedAt.current !== null && Date.now() - connectedAt.current >= stableAfterMs) failures.current = 0
      connectedAt.current = null
      const closure = consoleClosureOf(reason)
      setPhase(
        reconnects && !signInSent && closureReconnects(closure)
          ? { kind: 'reconnecting', closure }
          : { kind: 'closed', closure }
      )
    }
  }
}

import { backoffMs } from '@/lib/reconnect'
import { ActionResultError } from '@/shared/actions/action-result'
import type { LiveEvent, LiveEventStream, LiveTopic } from '@/shared/contracts/live-events'

export type LiveStreamStatus = 'connecting' | 'live' | 'reconnecting' | 'paused' | 'stopped'

const firstBackoffMs = 1_500
const maxBackoffMs = 30_000
const hiddenPauseMs = 5 * 60_000
/** A socket that closes sooner than this after it is ready counts as a failed attempt, not a clean close. */
const stableAfterMs = 2_000
/** The orchestrator sends a heartbeat every 15 s; a socket silent for three intervals is half-open. */
const silenceLimitMs = 45_000
/** A token authorizes the stream for 60 s, counted by the orchestrator from the moment it makes the token. */
const renewAfterMs = 45_000
const renewRetryMs = 5_000
/** The orchestrator's "try again later": the stream was too slow or there are too many. */
const tryAgainLater = 1013
const deniedCodes = new Set(['unauthenticated', 'forbidden', 'not_found'])
const deniedStatuses = new Set([401, 403, 404])

const isDenied = (error: unknown) =>
  error instanceof ActionResultError &&
  (deniedCodes.has(error.failure.code) || deniedStatuses.has(error.failure.status ?? 0))

type Frame = { type: 'ready' } | { type: 'changed'; topic: LiveTopic } | { type: 'event'; event: LiveEvent }

/** The frames this page acts on. A heartbeat or a type it does not know only shows the socket is alive. */
const readFrame = (data: unknown): Frame | null => {
  try {
    const frame = JSON.parse(String(data)) as {
      type?: unknown
      topic?: unknown
      event?: Partial<LiveEvent> | null
    } | null
    if (frame?.type === 'ready') return { type: 'ready' }
    if (frame?.type === 'changed' && typeof frame.topic === 'string') return frame as Frame
    if (frame?.type === 'event' && typeof frame.event?.kind === 'string') return frame as Frame
  } catch {
    // An unreadable frame is dropped; the snapshot after the next reconnect repairs any gap.
  }
  return null
}

export type LiveEventStreamOptions = {
  /** Asks the BFF for a token and the URL it opens. */
  mint: (signal: AbortSignal) => Promise<LiveEventStream>
  onEvent: (event: LiveEvent) => void
  onChange: (topic: LiveTopic) => void
  onStatus: (status: LiveStreamStatus) => void
  createSocket?: (url: string) => WebSocket
}

/**
 * One live subscription: mints a token, opens the socket and keeps it open by sending it a new token every 45 s. It
 * is live from the orchestrator's `ready`. A clean close of a socket that was live for two seconds mints again at
 * once; an error, a silent socket (no message for 45 s, heartbeats included), a close that asks to try again later,
 * one before `ready` and one right after it back off from 1.5 s to 30 s. It stops when the BFF answers 401, 403 or
 * 404, to a renewal too, and pauses after five minutes in a hidden tab until the tab is visible again. When the user
 * or the network comes back and the last message is older than 45 s, the computer slept, and it reconnects at once. A
 * reconnect that waits for its backoff runs as soon as the network is back.
 */
export const startLiveEventStream = ({
  mint,
  onEvent,
  onChange,
  onStatus,
  createSocket = url => new WebSocket(url)
}: LiveEventStreamOptions) => {
  /** Aborted when its connection is over, with whatever it still waits for. */
  let run = new AbortController()
  let socket: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined
  let silence: ReturnType<typeof setTimeout> | undefined
  let renewal: ReturnType<typeof setTimeout> | undefined
  /** On the computer's clock, which goes on while it sleeps. Timers may not. */
  let heardAt = 0
  let failures = 0
  let hasConnected = false
  let paused = false
  let stopped = false
  let status: LiveStreamStatus = 'connecting'

  const setStatus = (next: LiveStreamStatus) => {
    if (status === next) return
    status = next
    onStatus(next)
  }

  const teardown = () => {
    run.abort()
    clearTimeout(retry)
    retry = undefined
    clearTimeout(silence)
    clearTimeout(renewal)
    const connection = socket
    socket = null
    connection?.close()
  }

  const stop = () => {
    stopped = true
    teardown()
    setStatus('stopped')
  }

  const scheduleRetry = () => {
    retry = setTimeout(
      () => {
        retry = undefined
        void connect()
      },
      backoffMs(failures, firstBackoffMs, maxBackoffMs)
    )
    failures += 1
  }

  const connect = async () => {
    if (stopped || paused) return
    run = new AbortController()
    const { signal } = run
    setStatus(hasConnected ? 'reconnecting' : 'connecting')
    // Counted from before the request and on this clock alone, so neither a slow answer nor a server whose clock
    // differs makes the renewal late.
    const mintedAt = performance.now()
    let grant: LiveEventStream
    try {
      grant = await mint(signal)
    } catch (error) {
      if (signal.aborted) return
      if (isDenied(error)) stop()
      else scheduleRetry()
      return
    }
    if (signal.aborted) return
    let ready = false
    let failed = false
    let liveAt = 0
    let connection: WebSocket
    try {
      connection = createSocket(grant.streamUrl)
    } catch {
      scheduleRetry()
      return
    }
    socket = connection
    const renewIn = (delayMs: number) => {
      clearTimeout(renewal)
      renewal = setTimeout(() => void renew(), Math.max(0, delayMs))
    }
    const renew = async () => {
      const renewedAt = performance.now()
      try {
        const { token } = await mint(signal)
        if (signal.aborted) return
        connection.send(JSON.stringify({ type: 'renew', token }))
        renewIn(renewedAt + renewAfterMs - performance.now())
      } catch (error) {
        if (signal.aborted) return
        if (isDenied(error)) stop()
        // The orchestrator ends the stream when no renewal arrives in time, and then it reconnects.
        else renewIn(renewRetryMs)
      }
    }
    const closed = () => {
      if (socket !== connection) return
      run.abort()
      clearTimeout(silence)
      clearTimeout(renewal)
      socket = null
      const stable = ready && performance.now() - liveAt >= stableAfterMs
      if (stable) failures = 0
      if (stable && !failed) void connect()
      else {
        setStatus(hasConnected ? 'reconnecting' : 'connecting')
        scheduleRetry()
      }
    }
    const watchSilence = () => {
      heardAt = Date.now()
      clearTimeout(silence)
      silence = setTimeout(() => {
        if (socket !== connection) return
        failed = true
        connection.close()
        closed()
      }, silenceLimitMs)
    }
    watchSilence()
    connection.onmessage = message => {
      if (socket !== connection) return
      watchSilence()
      const frame = readFrame(message.data)
      if (!frame) return
      if (frame.type !== 'ready') {
        if (!ready) return
        if (frame.type === 'event') onEvent(frame.event)
        else onChange(frame.topic)
        return
      }
      if (ready) return
      ready = true
      liveAt = performance.now()
      hasConnected = true
      setStatus('live')
      renewIn(mintedAt + renewAfterMs - performance.now())
    }
    connection.onerror = () => {
      failed = true
    }
    connection.onclose = ({ code }) => {
      if (code === tryAgainLater) failed = true
      closed()
    }
  }

  const reconnectAfterSleep = () => {
    if (!socket || Date.now() - heardAt < silenceLimitMs) return
    teardown()
    void connect()
  }

  /** A computer that wakes is often used before its network is up, so by now the old socket may be gone. */
  const onOnline = () => {
    if (retry === undefined) {
      reconnectAfterSleep()
      return
    }
    teardown()
    failures = 0
    void connect()
  }

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      hiddenTimer ??= setTimeout(() => {
        hiddenTimer = undefined
        if (stopped) return
        paused = true
        teardown()
        setStatus('paused')
      }, hiddenPauseMs)
      return
    }
    clearTimeout(hiddenTimer)
    hiddenTimer = undefined
    if (!paused) {
      reconnectAfterSleep()
      return
    }
    if (stopped) return
    paused = false
    failures = 0
    void connect()
  }

  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('focus', reconnectAfterSleep)
  window.addEventListener('online', onOnline)
  if (document.visibilityState === 'hidden') onVisibility()
  void connect()

  return () => {
    stopped = true
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('focus', reconnectAfterSleep)
    window.removeEventListener('online', onOnline)
    clearTimeout(hiddenTimer)
    teardown()
  }
}

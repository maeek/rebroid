import { backoffMs } from '@/lib/reconnect'
import { ActionResultError } from '@/shared/actions/action-result'
import type {
  VirtualMachineEventStream,
  VirtualMachineStreamEvent,
  VirtualMachineStreamMessage
} from '@/shared/contracts/virtual-machines'

export type VirtualMachineStreamStatus = 'connecting' | 'live' | 'reconnecting' | 'paused' | 'stopped'

const firstBackoffMs = 1_500
const maxBackoffMs = 30_000
const hiddenPauseMs = 5 * 60_000
/** A socket that closes sooner than this after its snapshot counts as a failed attempt, not a clean close. */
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

const readMessage = (data: unknown): VirtualMachineStreamMessage | null => {
  try {
    const message = JSON.parse(String(data)) as Partial<VirtualMachineStreamMessage> | null
    if (message?.type === 'heartbeat') return { type: 'heartbeat' }
    if (message?.type === 'event' && typeof message.event?.kind === 'string')
      return message as VirtualMachineStreamMessage
  } catch {
    // An unreadable frame is dropped; the next snapshot after a reconnect repairs any gap.
  }
  return null
}

export type VirtualMachineStreamOptions = {
  /** Asks the BFF for a token and the URL it opens. */
  mint: (signal: AbortSignal) => Promise<VirtualMachineEventStream>
  onEvent: (event: VirtualMachineStreamEvent) => void
  /** Called after a reconnect's snapshot. */
  onReconnected?: () => void
  onStatus: (status: VirtualMachineStreamStatus) => void
  createSocket?: (url: string) => WebSocket
}

/**
 * One live subscription: mints a token, opens the socket and keeps it open by sending it a new token every 45 s. A
 * clean close of a socket that stayed up for two seconds after its snapshot mints again at once; an error, a silent
 * socket (no message for 45 s, heartbeats included), a close that asks to try again later, one before the snapshot
 * and one right after it back off from 1.5 s to 30 s. It stops when the BFF answers 401, 403 or 404, to a renewal
 * too, and pauses after five minutes in a hidden tab until the tab is visible again.
 */
export const startVirtualMachineStream = ({
  mint,
  onEvent,
  onReconnected,
  onStatus,
  createSocket = url => new WebSocket(url)
}: VirtualMachineStreamOptions) => {
  /** Aborted when its connection is over, with whatever it still waits for. */
  let run = new AbortController()
  let socket: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined
  let silence: ReturnType<typeof setTimeout> | undefined
  let renewal: ReturnType<typeof setTimeout> | undefined
  let failures = 0
  let hasConnected = false
  let paused = false
  let stopped = false
  let status: VirtualMachineStreamStatus = 'connecting'

  const setStatus = (next: VirtualMachineStreamStatus) => {
    if (status === next) return
    status = next
    onStatus(next)
  }

  const teardown = () => {
    run.abort()
    clearTimeout(retry)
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
    retry = setTimeout(() => void connect(), backoffMs(failures, firstBackoffMs, maxBackoffMs))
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
    let grant: VirtualMachineEventStream
    try {
      grant = await mint(signal)
    } catch (error) {
      if (signal.aborted) return
      if (isDenied(error)) stop()
      else scheduleRetry()
      return
    }
    if (signal.aborted) return
    let received = false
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
      const stable = received && Date.now() - liveAt >= stableAfterMs
      if (stable) failures = 0
      if (stable && !failed) void connect()
      else {
        setStatus(hasConnected ? 'reconnecting' : 'connecting')
        scheduleRetry()
      }
    }
    const watchSilence = () => {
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
      const parsed = readMessage(message.data)
      const event = parsed?.type === 'event' ? parsed.event : undefined
      if (!event) return
      if (!received && event.kind !== 'snapshot') return
      if (event.kind === 'snapshot') {
        received = true
        liveAt = Date.now()
        const reconnected = hasConnected
        hasConnected = true
        setStatus('live')
        renewIn(mintedAt + renewAfterMs - performance.now())
        onEvent(event)
        if (reconnected) onReconnected?.()
        return
      }
      onEvent(event)
    }
    connection.onerror = () => {
      failed = true
    }
    connection.onclose = ({ code }) => {
      if (code === tryAgainLater) failed = true
      closed()
    }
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
    if (!paused || stopped) return
    paused = false
    failures = 0
    void connect()
  }

  document.addEventListener('visibilitychange', onVisibility)
  if (document.visibilityState === 'hidden') onVisibility()
  void connect()

  return () => {
    stopped = true
    document.removeEventListener('visibilitychange', onVisibility)
    clearTimeout(hiddenTimer)
    teardown()
  }
}

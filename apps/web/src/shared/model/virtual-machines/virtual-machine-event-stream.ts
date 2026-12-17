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
  /** Asks the BFF for a token and the URL to open. */
  mint: (signal: AbortSignal) => Promise<VirtualMachineEventStream>
  onEvent: (event: VirtualMachineStreamEvent) => void
  /** Called after a reconnect's snapshot, so the caller can read the list again. */
  onReconnected: () => void
  onStatus: (status: VirtualMachineStreamStatus) => void
  createSocket?: (url: string) => WebSocket
}

/**
 * One live subscription: mints a token, opens the socket and keeps it open. A clean close of a socket that stayed
 * up for two seconds after its snapshot mints again at once; an error, a silent socket (no message for 45 s,
 * heartbeats included), a close before the snapshot and a close right after it back off from 1.5 s to 30 s. It
 * stops when the BFF answers 401, 403 or 404, and pauses after five minutes in a hidden tab until the tab is
 * visible again.
 */
export const startVirtualMachineStream = ({
  mint,
  onEvent,
  onReconnected,
  onStatus,
  createSocket = url => new WebSocket(url)
}: VirtualMachineStreamOptions) => {
  let run = new AbortController()
  let socket: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined
  let silence: ReturnType<typeof setTimeout> | undefined
  let backoff = firstBackoffMs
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
    const delay = backoff
    backoff = Math.min(backoff * 2, maxBackoffMs)
    retry = setTimeout(() => void connect(), delay)
  }

  const connect = async () => {
    if (stopped || paused) return
    const signal = run.signal
    setStatus(hasConnected ? 'reconnecting' : 'connecting')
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
    const closed = () => {
      if (socket !== connection) return
      clearTimeout(silence)
      socket = null
      const stable = received && Date.now() - liveAt >= stableAfterMs
      if (stable) backoff = firstBackoffMs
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
        onEvent(event)
        if (reconnected) onReconnected()
        return
      }
      onEvent(event)
    }
    connection.onerror = () => {
      failed = true
    }
    connection.onclose = closed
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
    run = new AbortController()
    backoff = firstBackoffMs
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

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ActionResultError } from '@/shared/actions/action-result'
import { useConsoleConnection } from './use-console-connection'
import type { ConsoleBlockKind, ConsoleSession } from './console-session'

const session: ConsoleSession = {
  url: 'wss://rebroid.test/console/vm/sessions/x',
  capabilities: { control: true, clipboard: true },
  pointer: 'tablet'
}

const failure = (status: number, messageKey?: string) =>
  new ActionResultError({
    message: 'Failed',
    messageKey: messageKey as never,
    code: status >= 500 ? 'upstream_unavailable' : 'forbidden',
    status,
    requestId: 'req-1'
  })
const sessionLimit = () => failure(429, 'errors.orchestrator.console_session_limit')
const machineOff = () => failure(409, 'errors.orchestrator.console_unavailable_state')

type Props = {
  block: ConsoleBlockKind | null
  machineRunning: boolean
  held?: boolean
  signInSentTo?: ConsoleSession
}

const setup = async (createSession = vi.fn().mockResolvedValue(session), initialProps: Partial<Props> = {}) => {
  const hook = renderHook((props: Props) => useConsoleConnection({ createSession, ...props }), {
    initialProps: { block: null, machineRunning: true, ...initialProps }
  })
  await act(async () => vi.advanceTimersByTimeAsync(0))
  const advance = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
  const phase = () => hook.result.current.phase
  const open = () => act(() => hook.result.current.connected())
  const close = (reason: string, reconnects?: boolean) => act(() => hook.result.current.closed(reason, reconnects))
  return { ...hook, createSession, advance, phase, open, close }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
})
afterEach(() => {
  Reflect.deleteProperty(document, 'visibilityState')
  vi.useRealTimers()
})

describe('useConsoleConnection', () => {
  it.each(['', 'closed', 'upstream_failed', 'remote_target_unreachable', 'slow_client', 'unverified'])(
    'reconnects by itself after %s',
    async reason => {
      const { createSession, phase, open, close, advance } = await setup()
      open()
      close(reason)
      expect(phase()).toEqual({ kind: 'reconnecting', closure: reason || 'lost' })
      await advance(500)
      expect(createSession).toHaveBeenCalledTimes(2)
      expect(phase().kind).toBe('connecting')
      open()
      expect(phase().kind).toBe('connected')
    }
  )

  it.each([
    'idle',
    'expired',
    'revoked',
    'denied',
    'console_auth_unsupported',
    'protocol_error',
    'limit',
    'identity_changed',
    'sign_in_refused',
    'remote_target_not_allowed'
  ])('stays closed after %s', async reason => {
    const { createSession, phase, open, close, advance } = await setup()
    open()
    close(reason)
    await advance(60_000)
    expect(phase()).toEqual({ kind: 'closed', closure: reason })
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('stays closed after a lost connection that only the person can open again', async () => {
    const { createSession, phase, open, close, advance } = await setup()
    open()
    close('', false)
    await advance(60_000)
    expect(phase()).toEqual({ kind: 'closed', closure: 'lost' })
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('gives a person who signs in over the socket all the time they need', async () => {
    const { createSession, phase, rerender, advance } = await setup()
    rerender({ block: null, machineRunning: true, held: true })
    await advance(100_000)
    expect(createSession).toHaveBeenCalledOnce()
    expect(phase().kind).toBe('connecting')
    rerender({ block: null, machineRunning: true, held: false })
    await advance(15_000)
    expect(createSession).toHaveBeenCalledTimes(2)
  })

  it('sends a sign-in once: an attempt that has it ends instead of starting over', async () => {
    const { createSession, phase, rerender, advance } = await setup()
    rerender({ block: null, machineRunning: true, signInSentTo: session })
    act(() => void window.dispatchEvent(new Event('online')))
    document.dispatchEvent(new Event('visibilitychange'))
    await advance(14_999)
    expect(createSession).toHaveBeenCalledOnce()
    expect(phase().kind).toBe('connecting')
    await advance(1)
    await advance(60_000)
    expect(phase()).toEqual({ kind: 'closed', closure: 'lost' })
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('waits for the person when the connection that has the sign-in never opened', async () => {
    const { createSession, phase, rerender, advance, close } = await setup()
    rerender({ block: null, machineRunning: true, signInSentTo: session })
    close('upstream_failed')
    await advance(60_000)
    expect(phase()).toEqual({ kind: 'closed', closure: 'upstream_failed' })
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('reconnects by itself again once the sign-in opened the console', async () => {
    const { createSession, rerender, open, advance, close } = await setup()
    rerender({ block: null, machineRunning: true, signInSentTo: session })
    open()
    close('')
    await advance(500)
    expect(createSession).toHaveBeenCalledTimes(2)
  })

  it('lets the pause grow while connections open and die at once, and starts over after a stable one', async () => {
    const { createSession, open, close, advance } = await setup()
    let mints = 1
    for (const pause of [500, 1_000, 2_000, 4_000, 5_000, 5_000]) {
      open()
      close('')
      await advance(pause - 1)
      expect(createSession).toHaveBeenCalledTimes(mints)
      await advance(1)
      mints += 1
      expect(createSession).toHaveBeenCalledTimes(mints)
    }
    open()
    await advance(5_000)
    close('')
    await advance(500)
    expect(createSession).toHaveBeenCalledTimes(mints + 1)
  })

  it('retries a mint after a network fault or a server error, and keeps why the console closed', async () => {
    const createSession = vi
      .fn()
      .mockResolvedValueOnce(session)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(failure(503))
      .mockResolvedValue(session)
    const { phase, open, close, advance } = await setup(createSession)
    open()
    close('unverified')
    await advance(500)
    expect(phase()).toEqual({ kind: 'reconnecting', closure: 'unverified' })
    await advance(1_000)
    expect(phase()).toEqual({ kind: 'reconnecting', closure: 'unverified' })
    await advance(2_000)
    expect(phase()).toMatchObject({ kind: 'connecting', after: { closure: 'unverified' } })
  })

  it.each([
    ['a refusal', failure(403), null],
    ['a known block', failure(502, 'errors.orchestrator.console_forwarding_refused'), 'forwarding-refused']
  ])('stops at %s', async (_name, error, block) => {
    const { createSession, phase, advance } = await setup(vi.fn().mockRejectedValue(error))
    await advance(60_000)
    expect(phase()).toMatchObject({ kind: 'failed', block })
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('makes no attempt in a hidden tab, and one at once when the tab shows', async () => {
    const { createSession, open, close, advance } = await setup()
    open()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    close('')
    await advance(60_000)
    expect(createSession).toHaveBeenCalledOnce()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
    await advance(0)
    expect(createSession).toHaveBeenCalledTimes(2)
  })

  it('starts over when a mint or a socket hangs, and keeps why the console closed', async () => {
    const createSession = vi
      .fn()
      .mockResolvedValueOnce(session)
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockResolvedValue(session)
    const { phase, open, close, advance } = await setup(createSession)
    open()
    close('')
    await advance(500)
    expect(createSession).toHaveBeenCalledTimes(2)
    await advance(14_999)
    expect(createSession).toHaveBeenCalledTimes(2)
    await advance(1)
    expect(createSession.mock.calls[1]?.[0].aborted).toBe(true)
    expect(createSession).toHaveBeenCalledTimes(3)
    expect(phase()).toMatchObject({ kind: 'connecting', after: { closure: 'lost' } })
    // This socket never connects.
    await advance(15_000)
    expect(createSession).toHaveBeenCalledTimes(4)
    open()
    await advance(60_000)
    expect(phase().kind).toBe('connected')
    expect(createSession).toHaveBeenCalledTimes(4)
  })

  it('starts over at once when the network returns during an attempt, also twice', async () => {
    const createSession = vi
      .fn()
      .mockResolvedValueOnce(session)
      .mockReturnValue(new Promise(() => undefined))
    const { open, close, advance } = await setup(createSession)
    open()
    window.dispatchEvent(new Event('online'))
    expect(createSession).toHaveBeenCalledOnce()
    close('')
    await advance(500)
    expect(createSession).toHaveBeenCalledTimes(2)
    act(() => void window.dispatchEvent(new Event('online')))
    expect(createSession).toHaveBeenCalledTimes(3)
    act(() => void window.dispatchEvent(new Event('online')))
    expect(createSession).toHaveBeenCalledTimes(4)
  })

  it('starts a hanging first open over as a reconnect', async () => {
    const createSession = vi
      .fn()
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockReturnValue(new Promise(() => undefined))
    const { result, phase, advance } = await setup(createSession)
    expect(result.current.reconnecting).toBeNull()
    await advance(15_000)
    expect(createSession).toHaveBeenCalledTimes(2)
    expect(phase().kind).toBe('minting')
    expect(result.current.reconnecting).toEqual({ kind: 'reconnecting', closure: null })
  })

  it('waits for a free session while it reconnects by itself, and stops at the limit otherwise', async () => {
    const createSession = vi
      .fn()
      .mockResolvedValueOnce(session)
      .mockRejectedValueOnce(sessionLimit())
      .mockRejectedValueOnce(sessionLimit())
      .mockResolvedValueOnce(session)
      .mockRejectedValue(sessionLimit())
    const { result, phase, open, close, advance } = await setup(createSession)
    open()
    close('')
    await advance(500)
    expect(phase()).toEqual({ kind: 'reconnecting', closure: 'lost' })
    await advance(1_000)
    expect(phase()).toEqual({ kind: 'reconnecting', closure: 'lost' })
    await advance(2_000)
    expect(phase().kind).toBe('connecting')
    act(() => result.current.connect())
    await advance(0)
    expect(phase()).toMatchObject({ kind: 'failed', block: 'session-limit' })
    await advance(60_000)
    expect(createSession).toHaveBeenCalledTimes(5)
  })

  it('ends the attempts on disconnect, and connects at once on request', async () => {
    const { result, createSession, phase, open, close, advance } = await setup()
    open()
    close('')
    act(() => result.current.disconnect())
    await advance(60_000)
    expect(phase().kind).toBe('disconnected')
    expect(createSession).toHaveBeenCalledOnce()
    act(() => result.current.connect())
    await advance(0)
    expect(createSession).toHaveBeenCalledTimes(2)
  })

  it('ends the attempts while the page shows a block', async () => {
    const { rerender, createSession, open, close, advance } = await setup()
    open()
    close('')
    rerender({ block: 'stopped', machineRunning: false })
    await advance(60_000)
    expect(createSession).toHaveBeenCalledOnce()
    rerender({ block: null, machineRunning: true })
    await advance(0)
    expect(createSession).toHaveBeenCalledTimes(2)
  })
})

describe('useConsoleConnection after the machine stopped', () => {
  it('reconnects after a stop and start the page never saw', async () => {
    const { phase, open, close, advance } = await setup()
    open()
    close('machine_stopped')
    expect(phase()).toEqual({ kind: 'closed', closure: 'machine_stopped' })
    await advance(500)
    expect(phase().kind).toBe('connecting')
  })

  it('keeps asking while the orchestrator says the machine is off and the page has not heard of it', async () => {
    const createSession = vi
      .fn()
      .mockResolvedValueOnce(session)
      .mockRejectedValueOnce(machineOff())
      .mockRejectedValueOnce(machineOff())
      .mockResolvedValue(session)
    const { phase, open, close, advance } = await setup(createSession)
    open()
    close('machine_stopped')
    await advance(500)
    expect(phase()).toMatchObject({ kind: 'failed', block: 'stopped' })
    await advance(1_000)
    expect(phase()).toMatchObject({ kind: 'failed', block: 'stopped' })
    await advance(2_000)
    expect(phase().kind).toBe('connecting')
  })

  it('waits while the page reads the machine as not running', async () => {
    const { rerender, createSession, open, close, advance } = await setup()
    open()
    rerender({ block: null, machineRunning: false })
    close('machine_stopped')
    await advance(60_000)
    expect(createSession).toHaveBeenCalledOnce()
    rerender({ block: null, machineRunning: true })
    await advance(500)
    expect(createSession).toHaveBeenCalledTimes(2)
  })
})

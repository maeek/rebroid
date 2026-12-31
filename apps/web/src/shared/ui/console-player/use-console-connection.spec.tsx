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
})

describe('useConsoleConnection', () => {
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
})

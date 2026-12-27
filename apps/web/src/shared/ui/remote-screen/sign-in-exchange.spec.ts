import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signInExchange, signInMessage, type SocketCredentials } from './sign-in-exchange'
import { asWebSocket, FakeSignInSocket } from './sign-in.test-support'

const credentials: SocketCredentials = { username: 'anna', password: 'test-password' }

const setup = () => {
  const socket = new FakeSignInSocket()
  const handlers = { onSignInNeeded: vi.fn(), onPrompts: vi.fn(), onReady: vi.fn(), onEnded: vi.fn() }
  const screen = { ready: vi.fn(), failed: vi.fn() }
  const stop = signInExchange(handlers)(asWebSocket(socket), screen)
  return { socket, handlers, screen, stop }
}

beforeEach(() => vi.stubGlobal('WebSocket', { OPEN: 1 }))
afterEach(() => vi.unstubAllGlobals())

describe('signInExchange', () => {
  it('sends the sign-in over the socket that asked for it', () => {
    const { socket, handlers } = setup()
    handlers.onSignInNeeded.mockImplementation((_problem, answer) => answer(credentials))
    socket.serverSends({ type: 'sign-in-needed', fields: 'username-password' })
    expect(handlers.onSignInNeeded).toHaveBeenCalledWith(null, expect.any(Function), '')
    expect(socket.sent).toEqual([{ type: 'sign-in', ...credentials }])
  })

  it.each([
    [undefined, 'refused'],
    ['passphrase', 'passphrase'],
    ['key', 'key']
  ] as const)('says what was wrong when it is asked again with %s', (problem, told) => {
    const { socket, handlers } = setup()
    handlers.onSignInNeeded.mockImplementationOnce((_problem, answer) => answer(credentials))
    socket.serverSends({ type: 'sign-in-needed', fields: 'username-password' })
    socket.serverSends({ type: 'sign-in-needed', fields: 'username-password', problem })
    expect(handlers.onSignInNeeded).toHaveBeenLastCalledWith(told, expect.any(Function), '')
  })

  it('says which command the sign-in is for', () => {
    const { socket, handlers } = setup()
    socket.serverSends({ type: 'sign-in-needed', fields: 'username-password', command: 'tmux new -A' })
    expect(handlers.onSignInNeeded).toHaveBeenCalledWith(null, expect.any(Function), 'tmux new -A')
  })

  it('hands over the socket in the turn of `ready`, and hears nothing after it', () => {
    const { socket, handlers, screen, stop } = setup()
    socket.serverSends({ type: 'ready', encrypted: false })
    expect(handlers.onReady).toHaveBeenCalledWith(false)
    expect(screen.ready).toHaveBeenCalledOnce()
    socket.serverSendsRaw(new ArrayBuffer(12))
    socket.serverCloses('closed')
    stop()
    expect(screen.failed).not.toHaveBeenCalled()
    expect(handlers.onEnded).not.toHaveBeenCalled()
  })

  it('passes on the questions of a server, and answers an empty round by itself', () => {
    const { socket, handlers } = setup()
    const round = { name: 'Two-factor', instructions: '', prompts: [{ text: 'Code: ', echo: false }] }
    socket.serverSends({ type: 'prompts', ...round })
    expect(handlers.onPrompts).toHaveBeenCalledWith({ ...round, number: 1 }, expect.any(Function))
    handlers.onPrompts.mock.calls[0]?.[1](['000000'])
    socket.serverSends({ type: 'prompts', name: '', instructions: '', prompts: [] })
    expect(socket.sent).toEqual([
      { type: 'answers', answers: ['000000'] },
      { type: 'answers', answers: [] }
    ])
    expect(handlers.onPrompts).toHaveBeenCalledOnce()
  })

  it.each([
    ['a picture', new ArrayBuffer(12)],
    ['no JSON', 'RFB 003.008'],
    ['an unknown message', '{"type":"welcome"}']
  ])('fails on %s before `ready`', (_name, data) => {
    const { socket, handlers, screen } = setup()
    socket.serverSendsRaw(data)
    expect(screen.failed).toHaveBeenCalledOnce()
    expect(handlers.onEnded).toHaveBeenCalledWith('protocol_error')
  })

  it('says once how it ended, and sends nothing afterwards', () => {
    const { socket, handlers, stop } = setup()
    socket.serverSends({ type: 'sign-in-needed', fields: 'password' })
    socket.serverCloses('idle')
    stop()
    expect(handlers.onEnded).toHaveBeenCalledExactlyOnceWith('idle')
    handlers.onSignInNeeded.mock.calls[0]?.[1](credentials)
    expect(socket.sent).toEqual([])
  })
})

describe('signInMessage', () => {
  it('takes no more questions than the contract allows', () => {
    const prompts = Array.from({ length: 9 }, () => ({ text: 'Code', echo: false }))
    expect(signInMessage(JSON.stringify({ type: 'prompts', name: '', instructions: '', prompts }))).toBeNull()
  })

  it('asks for no sign-in with a command that it cannot show', () => {
    expect(signInMessage('{"type":"sign-in-needed","fields":"username-password","command":["sh"]}')).toBeNull()
  })

  it('leaves out a problem it does not know', () => {
    const message = { type: 'sign-in-needed', fields: 'password', problem: 'other' }
    expect(signInMessage(JSON.stringify(message))).toEqual({ type: 'sign-in-needed', fields: 'password' })
  })
})

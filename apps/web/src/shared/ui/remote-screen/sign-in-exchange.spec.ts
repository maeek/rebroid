import { beforeEach, describe, expect, it, vi } from 'vitest'
import { signInExchange, signInMessage, type SocketCredentials } from './sign-in-exchange'
import { asWebSocket, FakeSignInSocket } from './sign-in.test-support'

const credentials: SocketCredentials = { username: 'anna', password: 'test-password' }

const setup = () => {
  const socket = new FakeSignInSocket()
  const handlers = {
    onSignInNeeded: vi.fn(),
    onPassphraseNeeded: vi.fn(),
    onPrompts: vi.fn(),
    onReady: vi.fn(),
    onEnded: vi.fn()
  }
  const screen = { ready: vi.fn(), failed: vi.fn() }
  const stop = signInExchange(handlers)(asWebSocket(socket), screen)
  return { socket, handlers, screen, stop }
}

beforeEach(() => vi.stubGlobal('WebSocket', { OPEN: 1 }))

describe('signInExchange', () => {
  it('sends the sign-in over the socket that asked for it', () => {
    const { socket, handlers } = setup()
    handlers.onSignInNeeded.mockImplementation((_problem, answer) => answer(credentials))
    socket.serverSends({ type: 'sign-in-needed', fields: 'username-password' })
    expect(handlers.onSignInNeeded).toHaveBeenCalledWith(null, expect.any(Function), '')
    expect(socket.sent).toEqual([{ type: 'sign-in', ...credentials }])
  })

  it('asks for the passphrase of a saved key, and says when it was wrong', () => {
    const { socket, handlers } = setup()
    handlers.onPassphraseNeeded.mockImplementation((_wrong, answer) => answer('test-passphrase'))
    socket.serverSends({ type: 'sign-in-needed', fields: 'passphrase' })
    socket.serverSends({ type: 'sign-in-needed', fields: 'passphrase', problem: 'passphrase' })
    expect(handlers.onPassphraseNeeded.mock.calls.map(([wrong]) => wrong)).toEqual([false, true])
    expect(socket.sent).toEqual([
      { type: 'sign-in', passphrase: 'test-passphrase' },
      { type: 'sign-in', passphrase: 'test-passphrase' }
    ])
  })

  it('says what is wrong with a saved sign-in', () => {
    const { socket, handlers } = setup()
    socket.serverSends({ type: 'sign-in-needed', fields: 'username-password', problem: 'certificate-expired' })
    expect(handlers.onSignInNeeded).toHaveBeenCalledWith('certificate-expired', expect.any(Function), '')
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
})

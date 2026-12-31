import { useImperativeHandle, type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast, toastFailure } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { defaultConnectionOptions } from '@/shared/ui/connection-access/use-connection-access'
import { RemoteScreen, type RemoteScreenProps } from './remote-screen'
import { asWebSocket, FakeSignInSocket } from './sign-in.test-support'
import type { ConsoleScreenProps } from '@/shared/ui/console-player/console-screen-props'
import type { SavedSignIn } from '@rebroid/core/contracts/saved-sign-ins'

const shown = vi.hoisted(() => ({ props: null as unknown }))
const player = () => shown.props as ConsoleScreenProps

vi.mock('@/shared/ui/console-player/console-screens', () => {
  const screenOf = (protocol: string) =>
    function FakeScreen(props: ConsoleScreenProps) {
      shown.props = props
      useImperativeHandle(props.handle, () => ({ focus: () => undefined, guestSize: () => null }))
      return <div data-testid={protocol} />
    }
  return { consoleScreens: { vnc: screenOf('vnc'), rdp: screenOf('rdp'), ssh: screenOf('ssh') } }
})
vi.mock('@/shared/ui/screen-stage/screen-stage', () => ({
  ScreenStage: ({ children }: { children?: ReactNode }) => <div>{children}</div>
}))

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))

const secret = 'test-password'
const pinned = `SHA256:${'a'.repeat(43)}`
const offered = `SHA256:${'b'.repeat(43)}`
let minted = 0
const createSession = vi.fn<RemoteScreenProps['createSession']>(async () => {
  minted += 1
  return { url: `wss://rebroid.test/console/remote/sessions/${minted}`, signIn: null }
})
const readIdentity = vi.fn<RemoteScreenProps['readIdentity']>()
const onTrust = vi.fn<RemoteScreenProps['onTrust']>()
const chooseSignIn = vi.fn<NonNullable<RemoteScreenProps['chooseSignIn']>>()

const show = (props: Partial<RemoteScreenProps> & Pick<RemoteScreenProps, 'protocol'>) =>
  render(
    <TooltipProvider>
      <RemoteScreen
        name='office'
        createSession={createSession}
        sessionsUrl='/api/bff/remote-desktops/office/sessions'
        readIdentity={readIdentity}
        onTrust={onTrust}
        {...props}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )

/** Opens the socket of the screen that shows, as the real screens do. */
const open = async (protocol: string) => {
  await screen.findByTestId(protocol)
  const socket = new FakeSignInSocket()
  const { signIn, onConnected } = player()
  signIn?.(asWebSocket(socket), { ready: onConnected, failed: () => undefined })
  return socket
}
const says = (socket: FakeSignInSocket, message: Parameters<FakeSignInSocket['serverSends']>[0]) =>
  act(() => socket.serverSends(message))
const closes = (socket: FakeSignInSocket | null, reason: string) =>
  act(() => {
    const { onClosed } = player()
    socket?.serverCloses(reason)
    onClosed({ reason, focused: false, picture: null })
  })
const form = () => screen.findByRole('dialog', { name: 'Sign in to office' })
const type = (dialog: HTMLElement, label: string, value: string) =>
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } })
const send = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Connect' }))

beforeEach(() => {
  minted = 0
  shown.props = null
  createSession.mockClear()
  readIdentity.mockReset().mockResolvedValue({ pinned, offered })
  onTrust.mockReset().mockResolvedValue(undefined)
  chooseSignIn.mockReset().mockResolvedValue(undefined)
  for (const mock of [getBff, sendBff, toast, toastFailure]) vi.mocked(mock).mockReset()
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.stubGlobal('WebSocket', { OPEN: 1 })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
})

describe('RemoteScreen after another identity answered', () => {
  it('tells the page when the session was withdrawn', async () => {
    const onWithdrawn = vi.fn()
    show({ protocol: 'ssh', onWithdrawn })
    closes(await open('ssh'), 'revoked')
    expect(onWithdrawn).toHaveBeenCalledOnce()
    expect(createSession).toHaveBeenCalledOnce()
  })
})

describe('RemoteScreen saving a sign-in', () => {
  const route = '/api/bff/saved-sign-ins'
  const save = (dialog: HTMLElement) =>
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Save this sign-in' }))
  const saved = (id: string) => ({ id, name: 'Work account', username: 'anna', domain: 'CORP', secret: 'password' })
  const asked = async (props: Partial<RemoteScreenProps> & Pick<RemoteScreenProps, 'protocol'>) => {
    show({ chooseSignIn, ...props })
    const socket = await open(props.protocol)
    says(socket, {
      type: 'sign-in-needed',
      fields: props.protocol === 'vnc' ? 'password' : 'username-password'
    })
    const dialog = await form()
    if (props.protocol === 'ssh') type(dialog, 'User name', 'anna')
    return { socket, dialog }
  }

  beforeEach(() => {
    vi.mocked(sendBff).mockResolvedValue(saved('new'))
    vi.mocked(getBff).mockResolvedValue({ signIns: [] })
  })

  it('deletes the new one again when the connection cannot use it', async () => {
    chooseSignIn.mockRejectedValue(new Error('changed'))
    const { socket, dialog } = await asked({ protocol: 'vnc' })
    save(dialog)
    type(dialog, 'Password', secret)
    send(dialog)
    says(socket, { type: 'ready', encrypted: true })
    await waitFor(() => expect(toastFailure).toHaveBeenCalled())
    expect(sendBff).toHaveBeenLastCalledWith(`${route}/new`, {}, 'DELETE')
  })
})

describe('a choice of saved sign-ins', () => {
  const saved = (id: string, part: Partial<SavedSignIn> = {}): SavedSignIn => ({
    id,
    name: `anna at ${id}`,
    username: 'anna',
    domain: '',
    secret: 'password',
    asksPassphrase: false,
    certificate: null,
    createdAt: '2026-12-17T10:01:00.000Z',
    updatedAt: '2026-12-17T10:01:00.000Z',
    ...part
  })
  const has = (...signIns: SavedSignIn[]) => vi.mocked(getBff).mockResolvedValue({ signIns })
  const asked = async (props: Partial<RemoteScreenProps> = {}, command = 'tmux') => {
    show({ protocol: 'ssh', options: { ...defaultConnectionOptions, command: 'tmux' }, chooseSignIn, ...props })
    const socket = await open('ssh')
    says(socket, { type: 'sign-in-needed', fields: 'username-password', command })
    return { socket, dialog: await form() }
  }
  const choice = (dialog: HTMLElement) => within(dialog).findByRole('combobox', { name: 'Sign-in' })

  it('lists only what the protocol can use', async () => {
    has(saved('one', { secret: 'key' }), saved('two', { username: '' }))
    show({ protocol: 'rdp', chooseSignIn })
    const dialog = await form()
    await waitFor(() => expect(getBff).toHaveBeenCalled())
    await act(() => Promise.resolve())
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('keeps the form open when the choice could not be made', async () => {
    has(saved('one'))
    chooseSignIn.mockRejectedValueOnce(new Error('changed'))
    const { dialog } = await asked()
    await choice(dialog)
    send(dialog)
    await waitFor(() => expect(toastFailure).toHaveBeenCalled())
    expect(await form()).toBeInTheDocument()
    expect(createSession).toHaveBeenCalledOnce()
  })
})

describe('the passphrase of a saved private key', () => {
  it('is asked for again when it was wrong, and signs in over the same connection', async () => {
    show({ protocol: 'ssh', signInId: 'one' })
    const socket = await open('ssh')
    says(socket, { type: 'sign-in-needed', fields: 'passphrase' })
    type(await form(), 'Passphrase', 'wrong')
    send(await form())
    says(socket, { type: 'sign-in-needed', fields: 'passphrase', problem: 'passphrase' })
    await waitFor(async () => expect(await form()).toHaveTextContent('Enter the correct passphrase'))
    expect(within(await form()).queryByLabelText('User name')).not.toBeInTheDocument()
    type(await form(), 'Passphrase', 'right')
    send(await form())
    expect(socket.sent).toEqual([
      { type: 'sign-in', passphrase: 'wrong' },
      { type: 'sign-in', passphrase: 'right' }
    ])
    expect(createSession).toHaveBeenCalledOnce()
  })
})

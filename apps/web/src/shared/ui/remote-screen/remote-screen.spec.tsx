import { useImperativeHandle, type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { defaultConnectionOptions } from '@/shared/ui/connection-access/use-connection-access'
import { RemoteScreen, type RemoteScreenProps } from './remote-screen'
import { asWebSocket, FakeSignInSocket } from './sign-in.test-support'
import type { ConsoleScreenProps } from '@/shared/ui/console-player/console-screen-props'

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
    </TooltipProvider>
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

const vnc = async () => {
  show({ protocol: 'vnc' })
  const socket = await open('vnc')
  says(socket, { type: 'sign-in-needed', fields: 'password' })
  const dialog = await form()
  type(dialog, 'Password', secret)
  send(dialog)
  return socket
}
const ssh = async () => {
  show({ protocol: 'ssh' })
  const socket = await open('ssh')
  says(socket, { type: 'sign-in-needed', fields: 'username-password' })
  const dialog = await form()
  type(dialog, 'User name', 'anna')
  return { socket, dialog }
}
const chooseKey = async (dialog: HTMLElement) => {
  fireEvent.click(within(dialog).getByRole('radio', { name: 'Private key' }))
  // Built from parts, so that no scanner takes it for a real one.
  const text = ['-----BEGIN OPENSSH', 'PRIVATE KEY-----\ntest'].join(' ')
  const file = Object.assign(new File([text], 'id_test'), { text: async () => text })
  fireEvent.change(within(dialog).getByLabelText('Private key', { selector: 'input[type=file]' }), {
    target: { files: [file] }
  })
  // The form reads the file in its own time.
  await act(() => Promise.resolve())
  return text
}

beforeEach(() => {
  minted = 0
  shown.props = null
  createSession.mockClear()
  readIdentity.mockReset().mockResolvedValue({ pinned, offered })
  onTrust.mockReset().mockResolvedValue(undefined)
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
afterEach(() => vi.unstubAllGlobals())

describe('RemoteScreen with VNC', () => {
  it('asks for the password over the open socket and says that the connection is not encrypted', async () => {
    const socket = await vnc()
    expect(socket.sent).toEqual([{ type: 'sign-in', password: secret }])
    says(socket, { type: 'ready', encrypted: false })
    expect(await screen.findByText('Not encrypted')).toBeInTheDocument()
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('keeps the password out of storage, the address and the page', async () => {
    const socket = await vnc()
    says(socket, { type: 'ready', encrypted: false })
    expect(JSON.stringify({ ...window.localStorage, ...window.sessionStorage })).not.toContain(secret)
    expect(player().url).not.toContain(secret)
    expect(document.documentElement.outerHTML).not.toContain(secret)
  })

  it('does not send the clipboard by itself at first, whatever the choice for virtual machines is', async () => {
    window.localStorage.setItem('rebroid.console-player.clipboard-sync', 'on')
    await vnc()
    expect(player().syncClipboard).toBe(false)
  })

  it('signs in again by itself after a lost connection', async () => {
    const socket = await vnc()
    says(socket, { type: 'ready', encrypted: false })
    closes(socket, '')
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(2), { timeout: 2_000 })
    await waitFor(() => expect(player().url).toMatch(/2$/))
    const next = await open('vnc')
    says(next, { type: 'sign-in-needed', fields: 'password' })
    expect(next.sent).toEqual([{ type: 'sign-in', password: secret }])
  })

  it('leaves it to the person to send a password again that never opened the screen', async () => {
    const socket = await vnc()
    closes(socket, '')
    expect(await screen.findByRole('button', { name: 'Reconnect' })).toBeInTheDocument()
    act(() => void window.dispatchEvent(new Event('online')))
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('shows the form again after a refusal, and connects only once it is answered', async () => {
    const socket = await vnc()
    closes(socket, 'sign_in_refused')
    const dialog = await form()
    expect(within(dialog).getByText('The computer rejected the sign-in.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Password')).toHaveValue('')
    expect(createSession).toHaveBeenCalledOnce()
    type(dialog, 'Password', 'another')
    send(dialog)
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(2))
  })

  it('keeps the form when the connection behind it ends, and gives the next one what is typed', async () => {
    show({ protocol: 'vnc' })
    const socket = await open('vnc')
    says(socket, { type: 'sign-in-needed', fields: 'password' })
    const dialog = await form()
    closes(socket, 'idle')
    expect(createSession).toHaveBeenCalledOnce()
    type(dialog, 'Password', secret)
    send(dialog)
    await waitFor(() => expect(player().url).toMatch(/2$/))
    const next = await open('vnc')
    says(next, { type: 'sign-in-needed', fields: 'password' })
    expect(next.sent).toEqual([{ type: 'sign-in', password: secret }])
  })
})

describe('RemoteScreen with SSH', () => {
  it('ends with the shell and waits for the person', async () => {
    const { socket, dialog } = await ssh()
    type(dialog, 'Password', secret)
    send(dialog)
    expect(socket.sent).toEqual([{ type: 'sign-in', username: 'anna', password: secret }])
    says(socket, { type: 'ready', encrypted: true })
    expect(screen.queryByText('Not encrypted')).not.toBeInTheDocument()
    // What the terminal reports after `exit`.
    closes(null, 'guest_ended')
    expect(await screen.findByText('The session on the computer ended.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeInTheDocument()
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('shows the questions of the server, and does not connect again by itself after answers', async () => {
    const { socket, dialog } = await ssh()
    send(dialog)
    says(socket, {
      type: 'prompts',
      name: 'Two-factor',
      instructions: '',
      prompts: [{ text: 'Verification code', echo: false }]
    })
    const questions = await screen.findByRole('dialog', { name: 'Continue signing in' })
    expect(within(questions).getByText('Two-factor')).toBeInTheDocument()
    type(questions, 'Verification code', '000000')
    send(questions)
    expect(socket.sent.at(-1)).toEqual({ type: 'answers', answers: ['000000'] })
    says(socket, { type: 'ready', encrypted: true })
    closes(socket, '')
    expect(await screen.findByText('The connection was lost.')).toBeInTheDocument()
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('uses a private key for one connection', async () => {
    const { socket, dialog } = await ssh()
    const privateKey = await chooseKey(dialog)
    type(dialog, 'Passphrase', secret)
    send(dialog)
    expect(socket.sent).toEqual([{ type: 'sign-in', username: 'anna', privateKey, passphrase: secret }])
    says(socket, { type: 'ready', encrypted: true })
    closes(socket, '')
    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect' }))
    await waitFor(() => expect(player().url).toMatch(/2$/))
    const next = await open('ssh')
    says(next, { type: 'sign-in-needed', fields: 'username-password' })
    expect(await form()).toBeInTheDocument()
    expect(next.sent).toEqual([])
  })

  it('asks for the passphrase alone when it does not open the key', async () => {
    const { socket, dialog } = await ssh()
    const privateKey = await chooseKey(dialog)
    send(dialog)
    says(socket, { type: 'sign-in-needed', fields: 'username-password', problem: 'passphrase' })
    const again = await form()
    await waitFor(() => expect(within(again).getByLabelText('Passphrase')).toBeInvalid())
    expect(within(again).queryByText('The computer rejected the sign-in.')).not.toBeInTheDocument()
    expect(within(again).getByLabelText('User name')).toHaveValue('anna')
    type(again, 'Passphrase', secret)
    send(again)
    expect(socket.sent.at(-1)).toEqual({ type: 'sign-in', username: 'anna', privateKey, passphrase: secret })
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('asks for another key when this one cannot be used', async () => {
    const { socket, dialog } = await ssh()
    await chooseKey(dialog)
    send(dialog)
    says(socket, { type: 'sign-in-needed', fields: 'username-password', problem: 'key' })
    const text = 'This key is damaged or of a type that Rebroid does not support.'
    const again = await form()
    expect(await within(again).findByText(text)).toBeInTheDocument()
    expect(within(again).queryByText('The computer rejected the sign-in.')).not.toBeInTheDocument()
    await chooseKey(again)
    expect(within(again).queryByText(text)).not.toBeInTheDocument()
  })

  it('compares the host keys and connects once the new one is trusted', async () => {
    show({ protocol: 'ssh' })
    const socket = await open('ssh')
    closes(socket, 'identity_changed')
    const dialog = await screen.findByRole('dialog', { name: 'The host key has changed' })
    expect(within(dialog).getByText(pinned)).toBeInTheDocument()
    expect(within(dialog).getByText(offered)).toBeInTheDocument()
    expect(createSession).toHaveBeenCalledOnce()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trust and connect' }))
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(2))
    expect(onTrust).toHaveBeenCalledExactlyOnceWith(offered)
  })
})

describe('RemoteScreen after another identity answered', () => {
  const title = { name: 'The host key has changed' }

  it('asks only once it read what this attempt met', async () => {
    let answer = (_identity: { pinned: string; offered: string }) => {}
    readIdentity.mockReturnValue(new Promise(resolve => (answer = resolve)))
    show({ protocol: 'ssh' })
    closes(await open('ssh'), 'identity_changed')
    await waitFor(() => expect(readIdentity).toHaveBeenCalledOnce())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await act(async () => answer({ pinned, offered }))
    const dialog = await screen.findByRole('dialog', title)
    expect(within(dialog).getByText(offered)).toBeInTheDocument()
  })

  it('tells the page when the session was withdrawn', async () => {
    const onWithdrawn = vi.fn()
    show({ protocol: 'ssh', onWithdrawn })
    closes(await open('ssh'), 'revoked')
    expect(onWithdrawn).toHaveBeenCalledOnce()
    expect(createSession).toHaveBeenCalledOnce()
  })
})

describe('RemoteScreen with Remote Desktop', () => {
  it('asks before it mints, and hands the sign-in to the player alone', async () => {
    show({ protocol: 'rdp' })
    const dialog = await form()
    expect(createSession).not.toHaveBeenCalled()
    type(dialog, 'User name', 'anna')
    type(dialog, 'Password', secret)
    send(dialog)
    await screen.findByTestId('rdp')
    expect(player().remoteDesktop?.credentials()).toEqual({ username: 'anna', password: secret, domain: undefined })
    expect(player().signIn).toBeUndefined()
    act(() => window.dispatchEvent(new Event('pagehide')))
    expect(player().remoteDesktop?.credentials()).toBeNull()
  })
})

describe('RemoteScreen with a saved sign-in', () => {
  const account = { username: 'anna', domain: '', password: secret }

  it('opens Remote Desktop without asking, and asks once the computer rejected it', async () => {
    createSession.mockResolvedValueOnce({ url: 'wss://rebroid.test/console/remote/sessions/1', signIn: account })
    show({ protocol: 'rdp', signInId: 'one', username: 'anna' })
    await screen.findByTestId('rdp')
    expect(createSession).toHaveBeenCalledExactlyOnceWith(expect.any(AbortSignal), { askSignIn: false })
    expect(player().remoteDesktop?.credentials()).toMatchObject({ username: 'anna', password: secret })

    closes(null, 'sign_in_refused')
    const dialog = await form()
    expect(within(dialog).getByLabelText('User name')).toHaveValue('anna')
    type(dialog, 'Password', 'another')
    send(dialog)
    await waitFor(() => expect(createSession).toHaveBeenLastCalledWith(expect.any(AbortSignal), { askSignIn: true }))
  })

  it('asks for Remote Desktop when the saved one could not be read', async () => {
    show({ protocol: 'rdp', signInId: 'one' })
    expect(await form()).toBeInTheDocument()
    expect(screen.queryByTestId('rdp')).not.toBeInTheDocument()
  })

  it('asks for another one over SSH once it was rejected', async () => {
    show({ protocol: 'ssh', signInId: 'one' })
    const socket = await open('ssh')
    expect(createSession).toHaveBeenLastCalledWith(expect.any(AbortSignal), { askSignIn: false })
    closes(socket, 'sign_in_refused')
    const dialog = await form()
    type(dialog, 'User name', 'anna')
    type(dialog, 'Password', secret)
    send(dialog)
    await waitFor(() => expect(createSession).toHaveBeenLastCalledWith(expect.any(AbortSignal), { askSignIn: true }))
  })

  it('only shows a screen that is set to view only', async () => {
    show({ protocol: 'vnc', options: { ...defaultConnectionOptions, viewOnly: true } })
    const socket = await open('vnc')
    says(socket, { type: 'ready', encrypted: true })
    expect(player().viewOnly).toBe(true)
  })
})

describe('RemoteScreen', () => {
  it('starts Remote Desktop with the same click, which asks for the sign-in', async () => {
    show({ protocol: 'rdp', connectAtOnce: false })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }))
    expect(await form()).toBeInTheDocument()
    expect(createSession).not.toHaveBeenCalled()
  })

  it('waits for a click where it is told to', async () => {
    show({ protocol: 'vnc', connectAtOnce: false })
    expect(createSession).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(createSession).toHaveBeenCalledOnce())
  })

  it('does not connect to a machine that is off', () => {
    show({ protocol: 'vnc', machineRunning: false })
    expect(createSession).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

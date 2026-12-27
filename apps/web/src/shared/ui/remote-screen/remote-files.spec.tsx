import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { RemoteFiles } from './remote-files'
import { FakeSignInSocket } from './sign-in.test-support'
import type { RemoteScreenProps } from './types'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))

class FakeSocket extends FakeSignInSocket {
  static readonly OPEN = 1
  static instances: FakeSocket[] = []
  constructor(readonly url: string) {
    super()
    FakeSocket.instances.push(this)
  }
}

let minted = 0
const createSession = vi.fn<RemoteScreenProps['createSession']>(async () => {
  minted += 1
  return { url: `wss://rebroid.test/console/vm/sessions/session-${minted}`, signIn: null }
})

type Props = Partial<React.ComponentProps<typeof RemoteFiles>>

/** The files with a place to show in, as a page has it, and a button that leaves that section. */
const Page = (props: Props) => {
  const [place, setPlace] = useState<HTMLElement | null>(null)
  const [shown, setShown] = useState(true)
  return (
    <>
      <button onClick={() => setShown(!shown)}>Other section</button>
      {shown ? <div ref={setPlace} /> : null}
      <RemoteFiles
        place={shown ? place : null}
        name='build'
        createSession={createSession}
        sessionsUrl='/api/bff/sessions'
        readIdentity={async () => ({ pinned: null, offered: null })}
        onTrust={async () => undefined}
        connectAtOnce
        signInId='saved'
        stopped={{ title: 'It is off.' }}
        {...props}
      />
    </>
  )
}
const show = (props: Props = {}) => render(<Page {...props} />, { wrapper: QueryClientWrapper })
const socket = async (number = 1) => {
  await waitFor(() => expect(FakeSocket.instances).toHaveLength(number))
  return FakeSocket.instances[number - 1]
}
const ready = (on: FakeSocket) => act(() => on.serverSends({ type: 'ready', encrypted: true }))

beforeEach(() => {
  minted = 0
  FakeSocket.instances = []
  vi.clearAllMocks()
  vi.mocked(getBff).mockResolvedValue({
    entries: [{ name: 'notes.txt', kind: 'file', bytes: 4, modifiedAt: null }],
    truncated: false,
    root: ''
  })
  vi.stubGlobal('WebSocket', FakeSocket)
})
afterEach(() => vi.unstubAllGlobals())

describe('RemoteFiles', () => {
  it('shows the files once the computer took the saved sign-in', async () => {
    show()
    expect(await screen.findByText('Connecting to build')).toBeInTheDocument()
    ready(await socket())
    expect((await screen.findAllByText('notes.txt')).length).toBeGreaterThan(0)
    expect(createSession).toHaveBeenCalledWith(expect.any(AbortSignal), { askSignIn: false })
    expect(vi.mocked(getBff).mock.calls[0][0]).toContain('/api/bff/sessions/session-1/files?')
  })

  it('waits for a click without a saved sign-in, and asks over the open socket', async () => {
    show({ connectAtOnce: false, signInId: null })
    expect(await screen.findByText('Sign in to see the files')).toBeInTheDocument()
    expect(createSession).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    const opened = await socket()
    act(() => opened.serverSends({ type: 'sign-in-needed', fields: 'username-password' }))
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to build' })
    fireEvent.change(within(dialog).getByLabelText('User name'), { target: { value: 'anna' } })
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'test-password' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect' }))
    expect(opened.sent).toEqual([{ type: 'sign-in', username: 'anna', password: 'test-password' }])
    ready(opened)
    expect((await screen.findAllByText('notes.txt')).length).toBeGreaterThan(0)
  })

  it('keeps the session while another section shows', async () => {
    show()
    const opened = await socket()
    ready(opened)
    await screen.findAllByText('notes.txt')
    fireEvent.click(screen.getByText('Other section'))
    expect(screen.queryByText('notes.txt')).toBeNull()
    expect(opened.readyState).toBe(1)
    fireEvent.click(screen.getByText('Other section'))
    expect((await screen.findAllByText('notes.txt')).length).toBeGreaterThan(0)
    expect(FakeSocket.instances).toHaveLength(1)
  })

  it('asks nothing while another section shows', async () => {
    show()
    const opened = await socket()
    fireEvent.click(screen.getByText('Other section'))
    act(() => opened.serverSends({ type: 'sign-in-needed', fields: 'username-password' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByText('Other section'))
    expect(await screen.findByText('Sign in to use build.')).toBeInTheDocument()
  })

  it('connects again after a lost connection, and not after its access was withdrawn', async () => {
    show()
    const first = await socket()
    ready(first)
    await screen.findAllByText('notes.txt')
    act(() => first.serverCloses('upstream_failed'))
    expect(await screen.findByText('Reconnecting to build')).toBeInTheDocument()
    const second = await socket(2)
    ready(second)
    await screen.findAllByText('notes.txt')

    act(() => second.serverCloses('revoked'))
    expect(await screen.findByText('You no longer have access to this remote desktop.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull()
  })

  it('says that the machine is off, and closes the session', async () => {
    const { rerender } = show()
    const opened = await socket()
    ready(opened)
    await screen.findAllByText('notes.txt')
    rerender(<Page machineRunning={false} />)
    expect(await screen.findByText('It is off.')).toBeInTheDocument()
    expect(opened.readyState).toBe(3)
  })

  it('leaves no session behind', async () => {
    const { unmount } = show()
    const opened = await socket()
    unmount()
    expect(opened.readyState).toBe(3)
    expect(sendBff).not.toHaveBeenCalled()
  })
})

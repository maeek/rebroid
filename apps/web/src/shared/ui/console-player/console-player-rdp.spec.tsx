import { useImperativeHandle } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConsolePlayer, type ConsolePlayerProps } from './console-player'
import type { ConsoleScreenProps } from './console-screen-props'
import type { ConsoleSession } from './console-session'

const guest = vi.hoisted(() => ({
  shown: null as { protocol: string; props: unknown } | null,
  sendCtrlAltDel: vi.fn(),
  sendWindowsKey: vi.fn(),
  offerFiles: vi.fn<(files: File[]) => Promise<void>>(),
  toast: vi.fn()
}))
const shown = () => guest.shown as { protocol: string; props: ConsoleScreenProps }

vi.mock('./console-screens', () => {
  const screenOf = (protocol: string) => (props: ConsoleScreenProps) => {
    guest.shown = { protocol, props }
    useImperativeHandle(props.handle, () => ({
      focus: () => undefined,
      guestSize: () => null,
      sendCtrlAltDel: guest.sendCtrlAltDel,
      sendWindowsKey: guest.sendWindowsKey,
      offerFiles: guest.offerFiles
    }))
    return <div data-testid={protocol} />
  }
  return { consoleScreens: { vnc: screenOf('vnc'), rdp: screenOf('rdp') } }
})
vi.mock('@/hooks/use-toast', async original => ({
  ...(await original<typeof import('@/hooks/use-toast')>()),
  toast: guest.toast
}))
vi.mock('@/hooks/use-desktop-viewport', () => ({ useDesktopViewport: () => true }))
vi.mock('@/shared/ui/screen-stage/screen-stage', () => ({
  ScreenStage: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}))

const session = (overrides: Partial<ConsoleSession> = {}): ConsoleSession => ({
  protocol: 'rdp',
  url: 'wss://rebroid.test/console/vm/sessions/5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f',
  capabilities: { control: true, clipboard: true },
  pointer: 'tablet',
  ...overrides
})

const player = (props: Partial<ConsolePlayerProps>) => (
  <TooltipProvider>
    <ConsolePlayer
      createSession={async () => session()}
      remoteDesktop={{ credentials: () => null }}
      machineRunning
      clipboard={{ state: 'agent-connected', reason: null }}
      capabilities={{ control: true, clipboard: true }}
      {...props}
    />
  </TooltipProvider>
)
const region = () => screen.getByRole('region', { name: 'Virtual machine console' })
const close = (reason: string) => act(() => shown().props.onClosed({ reason, focused: false, picture: null }))

beforeEach(() => {
  guest.shown = null
  window.localStorage.clear()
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

describe('the screen of a session', () => {
  it('follows the protocol of the session', async () => {
    render(player({}))
    expect(await screen.findByTestId('rdp')).toBeInTheDocument()
    expect(screen.queryByTestId('vnc')).not.toBeInTheDocument()
  })

  it('is the console where the session names no protocol', async () => {
    render(player({ remoteDesktop: undefined, createSession: async () => session({ protocol: undefined }) }))
    expect(await screen.findByTestId('vnc')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Windows key' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Keyboard', { selector: 'input' })).toBeInTheDocument()
  })
})

describe('ConsolePlayer with RDP', () => {
  it('offers its own keys and none of the controls of the console', async () => {
    render(player({}))
    await screen.findByTestId('rdp')
    expect(screen.getByRole('button', { name: 'Ctrl+Alt+Del' })).toBeDisabled()
    act(() => shown().props.onConnected())
    fireEvent.click(screen.getByRole('button', { name: 'Ctrl+Alt+Del' }))
    fireEvent.click(screen.getByRole('button', { name: 'Windows key' }))
    expect(guest.sendCtrlAltDel).toHaveBeenCalledOnce()
    expect(guest.sendWindowsKey).toHaveBeenCalledOnce()
    for (const name of ['Send keys', 'Picture and connection'])
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    expect(screen.queryByText('View only')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Keyboard', { selector: 'input' })).not.toBeInTheDocument()
  })

  it('gives a sign-in out once for one click, whatever happens to the tab or the network', async () => {
    const createSession = vi.fn(async () => session())
    render(player({ createSession, remoteDesktop: { credentials: () => ({ username: 'anna', password: 'test' }) } }))
    await screen.findByTestId('rdp')
    act(() => void shown().props.remoteDesktop?.credentials())
    act(() => void window.dispatchEvent(new Event('online')))
    close('upstream_failed')
    expect(await screen.findByRole('button', { name: 'Reconnect' })).toBeInTheDocument()
    expect(createSession).toHaveBeenCalledOnce()
  })

  describe('and its files', () => {
    const connect = async () => {
      const view = render(player({}))
      await screen.findByTestId('rdp')
      act(() => shown().props.onConnected())
      return view
    }
    const titles = () => guest.toast.mock.calls.map(([{ title }]) => title as string)
    /** Files are chosen in the panel of the clipboard, which closes for the person to paste them. */
    const openPanel = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
      await screen.findByRole('dialog', { name: 'Clipboard' })
    }
    const choose = async (...names: string[]) => {
      await openPanel()
      fireEvent.change(screen.getByLabelText('Send files', { selector: 'input' }), {
        target: { files: names.map(name => new File(['a'], name)) }
      })
    }
    beforeEach(() => {
      guest.toast.mockReset()
      guest.offerFiles.mockReset()
    })

    it('saves what was copied in the guest', async () => {
      const read = vi.fn(async () => new Blob(['a']))
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:a', revokeObjectURL: () => undefined }))
      await connect()
      await openPanel()
      expect(screen.getByText('Files copied on the computer appear here.')).toBeInTheDocument()
      act(() => shown().props.onCopiedFiles([{ name: 'may.pdf', path: 'reports\\may.pdf', bytes: 1536, read }]))
      fireEvent.click(screen.getByRole('button', { name: 'Download may.pdf' }))
      await waitFor(() => expect(click).toHaveBeenCalledOnce())
      expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('may.pdf')

      read.mockRejectedValueOnce(new Error('internal'))
      fireEvent.click(screen.getByRole('button', { name: 'Download may.pdf' }))
      await waitFor(() => expect(titles()).toEqual(['may.pdf was not downloaded']))
      click.mockRestore()
    })

    it('says to paste what was chosen, and how that ended', async () => {
      await connect()
      guest.offerFiles.mockResolvedValueOnce(undefined)
      await choose('a.txt', 'b.txt')
      expect(guest.offerFiles.mock.calls[0][0].map(({ name }) => name)).toEqual(['a.txt', 'b.txt'])
      await waitFor(() =>
        expect(titles()).toEqual(['Paste on the computer to finish sending 2 files', '2 files were sent'])
      )
      guest.toast.mockReset()
      guest.offerFiles.mockRejectedValueOnce(new Error('internal'))
      await choose('a.txt')
      await waitFor(() => expect(titles().at(-1)).toBe('1 file was not sent'))
    })

    it('asks for no second paste of files that were pasted on the screen', async () => {
      await connect()
      await act(async () => shown().props.onSentFiles(2, Promise.resolve(), true))
      expect(titles()).toEqual(['2 files were sent'])
      act(() => shown().props.onSentFiles(1, new Promise(() => {}), false))
      expect(titles().at(-1)).toBe('Paste on the computer to finish sending 1 file')
    })

    it('says nothing about files whose place others took', async () => {
      await connect()
      let settle = () => {}
      guest.offerFiles.mockReturnValueOnce(
        new Promise(resolve => {
          settle = resolve
        })
      )
      guest.offerFiles.mockReturnValueOnce(new Promise(() => {}))
      await choose('a.txt')
      await choose('b.txt')
      await act(async () => settle())
      expect(titles().filter(title => title.endsWith('sent'))).toEqual([])
    })
  })

  it('switches the sound and keeps the choice', async () => {
    render(player({}))
    await screen.findByTestId('rdp')
    expect(shown().props.sound).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Sound', pressed: true }))
    expect(screen.getByRole('button', { name: 'Sound', pressed: false })).toBeInTheDocument()
    expect(shown().props.sound).toBe(false)
  })

  it('moves the focus to its controls when the person leaves the guest', async () => {
    render(player({}))
    await screen.findByTestId('rdp')
    act(() => shown().props.onConnected())
    act(() => shown().props.onLeave())
    expect(screen.getByRole('button', { name: 'Ctrl+Alt+Del' })).toHaveFocus()
  })

  it('mints nothing while a question is open, and starts once it is answered', async () => {
    const createSession = vi.fn(async () => session())
    const answer = vi.fn()
    const prompt = { name: 'sign-in', title: 'Sign in first', actions: [{ label: 'Answer', onClick: answer }] }
    const view = render(player({ createSession, prompt }))
    expect(region()).toHaveAttribute('data-state', 'prompt')
    expect(screen.getByText('Sign in first')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }))
    expect(answer).toHaveBeenCalledOnce()
    expect(createSession).not.toHaveBeenCalled()
    view.rerender(player({ createSession, prompt: null }))
    expect(await screen.findByTestId('rdp')).toBeInTheDocument()
    expect(createSession).toHaveBeenCalledOnce()
  })

  it.each([
    ['workflow', 'The connection closed because a workflow uses this virtual machine.'],
    ['protocol_error', 'The console connection ended after a protocol error.'],
    ['guest_ended', 'The guest ended the session.']
  ])('stays closed after %s, says why and offers the console', async (reason, text) => {
    const openConsole = vi.fn()
    const createSession = vi.fn(async () => session())
    render(player({ createSession, fallbackAction: { label: 'Open console', onClick: openConsole } }))
    await screen.findByTestId('rdp')
    act(() => shown().props.onConnected())
    close(reason)
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open console' }))
    expect(openConsole).toHaveBeenCalledOnce()
    expect(createSession).toHaveBeenCalledOnce()
  })

  it('takes a new session after a lost connection', async () => {
    const createSession = vi.fn(async () => session())
    render(player({ createSession }))
    await screen.findByTestId('rdp')
    act(() => shown().props.onConnected())
    close('upstream_failed')
    expect(screen.getByText('The console of the virtual machine could not be reached.')).toBeInTheDocument()
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(2), { timeout: 3000 })
  })

  it('tells its caller that the person disconnected', async () => {
    const onDisconnect = vi.fn()
    render(player({ onDisconnect }))
    await screen.findByTestId('rdp')
    act(() => shown().props.onConnected())
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(onDisconnect).toHaveBeenCalledOnce()
    expect(screen.getByText('The console is disconnected.')).toBeInTheDocument()
  })
})

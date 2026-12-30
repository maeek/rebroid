import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast } from '@/hooks/use-toast'
import { ActionResultError } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { stubViewport } from '@/shared/testing/viewport'
import { ConsolePlayer, type ConsolePlayerProps } from './console-player'
import { consoleClipboardSyncKey, consoleQualityKey, consoleScalingKey } from './console-preferences'
import { encodeQemuAudioFromServer, encoding, FakeConsoleSocket } from './console-socket.test-support'
import type { ConsoleSession } from './console-session'

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class ImageDataStub {
  constructor(
    readonly data: Uint8ClampedArray,
    readonly width: number,
    readonly height: number
  ) {}
}

const context = new Proxy(
  {},
  { get: (_target, property) => (property === 'canvas' ? undefined : () => ({ data: [] })) }
)

const session = (overrides: Partial<ConsoleSession> = {}): ConsoleSession => ({
  url: 'wss://rebroid.test/console/vm/sessions/5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f',
  capabilities: { control: true, clipboard: true },
  pointer: 'tablet',
  ...overrides
})

const mintFailure = (messageKey: string) =>
  new ActionResultError({
    message: 'Failed',
    messageKey: messageKey as never,
    code: 'conflict',
    status: 409,
    requestId: 'req-1'
  })

const renderPlayer = (props: Partial<ConsolePlayerProps> = {}) => {
  const createSession = vi.fn().mockResolvedValue(session())
  const view = render(
    <TooltipProvider>
      <ConsolePlayer
        createSession={createSession}
        machineRunning
        clipboard={{ state: 'agent-connected', reason: null }}
        capabilities={{ control: true, clipboard: true }}
        {...props}
      />
    </TooltipProvider>
  )
  const player = () => screen.getByRole('region', { name: 'Virtual machine console' })
  return { ...view, createSession, player }
}

const connected = async (player: () => HTMLElement) =>
  waitFor(() => expect(player()).toHaveAttribute('data-state', 'connected'), { timeout: 3000 })

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('ImageData', ImageDataStub)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
  stubViewport('desktop')
  FakeConsoleSocket.reset()
  vi.stubGlobal('WebSocket', FakeConsoleSocket)
  window.localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ConsolePlayer connection', () => {
  it('mints a session, opens its own socket and shows the screen once connected', async () => {
    const { player, createSession } = renderPlayer()
    expect(player()).toHaveAttribute('data-state', 'minting')
    await connected(player)
    expect(createSession).toHaveBeenCalledTimes(1)
    expect(FakeConsoleSocket.last.url).toContain('/console/vm/sessions/')
  })

  it('sends keys and pointer input only with control, and sets view-only from the session capabilities', async () => {
    const { player } = renderPlayer({
      createSession: vi.fn().mockResolvedValue(session({ capabilities: { control: false, clipboard: false } })),
      capabilities: { control: false, clipboard: false }
    })
    await connected(player)
    expect(screen.getByText('View only')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send keys' })).not.toBeInTheDocument()
    const server = FakeConsoleSocket.server
    expect(server.messages.some(message => message.type === 'keyEvent')).toBe(false)
  })

  it('offers sound once the machine has some, and keeps the choice', async () => {
    class Decoder {
      static isConfigSupported = async () => ({ supported: true })
    }
    vi.stubGlobal('AudioDecoder', Decoder)
    const { player } = renderPlayer()
    await connected(player)
    const { server } = FakeConsoleSocket
    await waitFor(() =>
      expect(
        server.messages.some(
          message => message.type === 'setEncodings' && message.encodings.includes(encoding.opusAudio)
        )
      ).toBe(true)
    )
    expect(screen.queryByRole('button', { name: 'Sound' })).not.toBeInTheDocument()
    server.sendRaw(encodeQemuAudioFromServer('begin'))
    fireEvent.click(await screen.findByRole('button', { name: 'Sound', pressed: true }))
    expect(screen.getByRole('button', { name: 'Sound', pressed: false })).toBeInTheDocument()
    await waitFor(() => {
      const lists = server.messages.filter(message => message.type === 'setEncodings')
      expect(lists.at(-1)?.encodings).not.toContain(encoding.opusAudio)
    })
  })

  it('sends Ctrl+Alt+Del to the guest from the send-keys panel', async () => {
    const { player } = renderPlayer()
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Send keys' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Ctrl+Alt+Del' }))
    await waitFor(() => {
      const types = FakeConsoleSocket.server.messages.map(message => message.type)
      expect(types.filter(type => type === 'keyEvent' || type === 'qemuExtendedKeyEvent').length, types.join()).toBe(6)
    })
  })

  it('combines held modifiers with a key of the panel, or with one typed on the own keyboard', async () => {
    const { player } = renderPlayer()
    await connected(player)
    const keysyms = () =>
      FakeConsoleSocket.server.messages.flatMap(message =>
        message.type === 'keyEvent' || message.type === 'qemuExtendedKeyEvent' ? [message.keysym] : []
      )
    fireEvent.click(screen.getByRole('button', { name: 'Send keys' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Ctrl' }))
    expect(screen.getByRole('button', { name: 'Ctrl' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'C' }))
    await waitFor(() => expect(keysyms()).toEqual([0xffe3, 0x63, 0x63, 0xffe3]))
    expect(screen.getByRole('button', { name: 'Ctrl' })).toHaveAttribute('aria-pressed', 'false')

    // The shortcut of the same name has no pressed state.
    fireEvent.click(screen.getByRole('button', { name: 'Super', pressed: false }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Super', pressed: true }), { key: 'r', code: 'KeyR' })
    await waitFor(() => expect(keysyms().slice(4)).toEqual([0xffeb, 0x72, 0x72, 0xffeb]))
  })

  it('passes the clipboard to the guest', async () => {
    const { player } = renderPlayer()
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    fireEvent.change(await screen.findByLabelText('Text to send to the guest'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send to guest' }))
    await waitFor(() =>
      expect(FakeConsoleSocket.server.messages.some(message => message.type === 'clientCutText')).toBe(true)
    )
  })

  it('shows the last text received from the guest', async () => {
    const { player } = renderPlayer()
    await connected(player)
    FakeConsoleSocket.server.sendServerCutText('from the guest')
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    expect(await screen.findByText('from the guest')).toBeInTheDocument()
  })

  it.each([
    ['agent-disconnected', null, /^The guest does not answer/],
    ['unavailable', 'no-channel', /^The clipboard is not set up for this machine/],
    ['unavailable', 'spice-agent-channel', /^Another remote viewer, SPICE, uses the clipboard/],
    ['unavailable', 'host-too-old', /^The host's virtualization software is too old/],
    ['unavailable', 'restart-required', 'The clipboard works after the machine is shut down and started.']
  ] as const)('says why the clipboard is unavailable when it is %s (%s)', async (state, reason, text) => {
    const { player } = renderPlayer({
      clipboard: { state, reason }
    })
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send to guest' })).not.toBeInTheDocument()
  })

  it('disables the clipboard without the capability', async () => {
    const { player } = renderPlayer({
      createSession: vi.fn().mockResolvedValue(session({ capabilities: { control: true, clipboard: false } })),
      capabilities: { control: true, clipboard: false }
    })
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    expect(await screen.findByText('This account cannot use the clipboard of virtual machines.')).toBeInTheDocument()
  })

  it('cancels a connection in progress and connects again on request', async () => {
    const never = new Promise<ConsoleSession>(() => undefined)
    const createSession = vi.fn().mockReturnValueOnce(never).mockResolvedValue(session())
    const { player } = renderPlayer({ createSession })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('The console is disconnected.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await connected(player)
    expect(createSession).toHaveBeenCalledTimes(2)
  })

  it('stays disconnected when a mint that was cancelled resolves', async () => {
    let resolve: (value: ConsoleSession) => void = () => undefined
    const createSession = vi.fn(
      () =>
        new Promise<ConsoleSession>(done => {
          resolve = done
        })
    )
    renderPlayer({ createSession })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await act(async () => resolve(session()))
    expect(screen.getByText('The console is disconnected.')).toBeInTheDocument()
    expect(FakeConsoleSocket.instances).toHaveLength(0)
  })

  it('aborts the mint when disconnecting', async () => {
    let signal: AbortSignal | undefined
    const createSession = vi.fn((given: AbortSignal) => {
      signal = given
      return new Promise<ConsoleSession>(() => undefined)
    })
    renderPlayer({ createSession })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(signal?.aborted).toBe(true)
  })

  it('disconnects from the toolbar', async () => {
    const { player } = renderPlayer()
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(screen.getByText('The console is disconnected.')).toBeInTheDocument()
  })
})

describe('ConsolePlayer states', () => {
  it.each([
    ['stopped', 'The virtual machine is stopped.'],
    ['setup-required', 'The console needs setup.'],
    ['restart-required', 'Console setup applies when the machine is shut down and started.'],
    ['unreachable', 'The console socket is outside the mounted directories.'],
    ['forwarding-refused', 'The host refused the console channel.'],
    ['session-limit', 'Too many open consoles.']
  ] as const)('shows %s in place of the screen without minting', async (block, title) => {
    const { createSession } = renderPlayer({ block })
    expect(await screen.findByText(title)).toBeInTheDocument()
    expect(createSession).not.toHaveBeenCalled()
  })

  it('offers the actions the caller gives for a state, and the reason for setup', async () => {
    const onClick = vi.fn()
    renderPlayer({
      block: 'setup-required',
      blockDetail: 'The machine has no VNC graphics.',
      blockActions: { 'setup-required': [{ label: 'Set up console', onClick }] }
    })
    expect(screen.getByText('The machine has no VNC graphics.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Set up console' }))
    expect(onClick).toHaveBeenCalled()
  })

  it('offers no action for an unreachable console or a refused channel', () => {
    const { rerender } = renderPlayer({ block: 'unreachable' })
    expect(within(screen.getByRole('alert')).queryAllByRole('button')).toHaveLength(0)
    rerender(
      <TooltipProvider>
        <ConsolePlayer
          createSession={vi.fn()}
          machineRunning
          clipboard={{ state: 'unavailable', reason: null }}
          capabilities={{ control: true, clipboard: true }}
          block='forwarding-refused'
        />
      </TooltipProvider>
    )
    expect(within(screen.getByRole('alert')).queryAllByRole('button')).toHaveLength(0)
  })

  it.each([
    ['console_session_limit', 'Too many open consoles.'],
    ['console_forwarding_refused', 'The host refused the console channel.'],
    ['console_setup_required', 'The console needs setup.'],
    ['console_restart_required', 'Console setup applies when the machine is shut down and started.'],
    ['console_unreachable', 'The console socket is outside the mounted directories.'],
    ['console_unavailable_state', 'The virtual machine is stopped.']
  ])('turns a refused mint (%s) into its state', async (code, title) => {
    const createSession = vi.fn().mockRejectedValue(mintFailure(`errors.orchestrator.${code}`))
    renderPlayer({ createSession })
    expect(await screen.findByText(title)).toBeInTheDocument()
  })

  it('retries after a session limit and after a failed mint', async () => {
    const createSession = vi
      .fn()
      .mockRejectedValueOnce(mintFailure('errors.orchestrator.console_session_limit'))
      .mockResolvedValue(session())
    const { player } = renderPlayer({ createSession })
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    await connected(player)
    expect(createSession).toHaveBeenCalledTimes(2)
  })

  it('shows another mint failure with a retry', async () => {
    renderPlayer({ createSession: vi.fn().mockRejectedValue(mintFailure('errors.action.failed')) })
    expect(await screen.findByText('The console could not be opened.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('connects when a stopped machine is started', async () => {
    const { player, rerender, createSession } = renderPlayer({ block: 'stopped', machineRunning: false })
    expect(createSession).not.toHaveBeenCalled()
    rerender(
      <TooltipProvider>
        <ConsolePlayer
          createSession={createSession}
          machineRunning
          clipboard={{ state: 'agent-connected', reason: null }}
          capabilities={{ control: true, clipboard: true }}
          block={null}
        />
      </TooltipProvider>
    )
    await connected(player)
  })
})

describe('ConsolePlayer in the mini-player', () => {
  it('shows only the screen, scaled to fit, and reports why it closed', async () => {
    const onClosure = vi.fn()
    const { player } = renderPlayer({ variant: 'mini', onClosure })
    await connected(player)
    expect(screen.queryByRole('button', { name: 'Send keys' })).not.toBeInTheDocument()
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    expect(onClosure).toHaveBeenLastCalledWith(null)
    act(() => FakeConsoleSocket.last.serverClose(1000, 'machine_stopped'))
    await screen.findByText('The virtual machine stopped.')
    expect(onClosure).toHaveBeenLastCalledWith('machine_stopped')
  })

  it('offers the pin action in the toolbar only when the caller has a mini-player', async () => {
    const onPin = vi.fn()
    const { player } = renderPlayer({ onPin })
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Show in mini-player' }))
    expect(onPin).toHaveBeenCalledOnce()
  })
})

describe('ConsolePlayer closes', () => {
  const closeWith = async (code: number, reason: string, props: Partial<ConsolePlayerProps> = {}) => {
    const rendered = renderPlayer(props)
    await connected(rendered.player)
    act(() => FakeConsoleSocket.last.serverClose(code, reason))
    return rendered
  }

  it.each([
    ['machine_stopped', 1000, 'The virtual machine stopped.', true],
    ['idle', 1000, 'The console closed after being idle.', true],
    ['expired', 1000, 'The console session reached its time limit.', true],
    ['revoked', 1008, 'Access to this console was withdrawn.', false],
    ['denied', 1008, 'Rebroid refused this console connection.', false],
    [
      'console_auth_unsupported',
      1011,
      'The console of the virtual machine uses an authentication Rebroid does not support.',
      true
    ],
    ['protocol_error', 1011, 'The console connection ended after a protocol error.', true],
    ['limit', 1013, 'Too many consoles are open.', true]
  ])('shows the text for %s and offers Reconnect only when allowed', async (reason, code, text, reconnects) => {
    await closeWith(code, reason)
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reconnect' }) !== null).toBe(reconnects)
  })

  it.each([
    ['closed', 1000, 'The console was closed.'],
    ['upstream_failed', 1011, 'The console of the virtual machine could not be reached.'],
    ['slow_client', 1013, 'The console closed because the browser did not keep up with the screen.'],
    ['unverified', 1013, 'Rebroid could not check the access to this console.'],
    ['', 1006, 'The console connection was lost.']
  ])('reconnects after %s and says why', async (reason, code, text) => {
    const { player, createSession } = await closeWith(code, reason)
    expect(screen.getByText('Reconnecting to the console')).toBeInTheDocument()
    expect(screen.getByText(text)).toBeInTheDocument()
    await connected(player)
    expect(createSession).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Reconnecting to the console')).not.toBeInTheDocument()
  })

  it('reconnects at once on request, or not at all once cancelled', async () => {
    const { player, createSession } = await closeWith(1006, '')
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect now' }))
    expect(createSession).toHaveBeenCalledTimes(2)
    await connected(player)
    act(() => FakeConsoleSocket.last.serverClose(1006, ''))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('The console is disconnected.')).toBeInTheDocument()
  })

  const canvasOf = (player: () => HTMLElement) =>
    // eslint-disable-next-line testing-library/no-node-access -- noVNC's canvas has no role.
    player().querySelector('canvas')

  it('gives the focus back to the screen that had it', async () => {
    const { player } = renderPlayer()
    await connected(player)
    canvasOf(player)?.focus()
    act(() => FakeConsoleSocket.last.serverClose(1006, ''))
    expect(document.body).toHaveFocus()
    await connected(player)
    expect(canvasOf(player)).toHaveFocus()
  })

  it('leaves the focus alone when the screen did not have it, or the user moved it since', async () => {
    const { player } = await closeWith(1006, '')
    await connected(player)
    expect(document.body).toHaveFocus()

    canvasOf(player)?.focus()
    act(() => FakeConsoleSocket.last.serverClose(1006, ''))
    const keyboard = screen.getByLabelText('Keyboard')
    keyboard.focus()
    await connected(player)
    expect(keyboard).toHaveFocus()
  })

  it('reconnects in the mini-player too, with the same actions', async () => {
    const { player } = await closeWith(1006, '', { variant: 'mini' })
    expect(screen.getByText('Reconnecting to the console')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reconnect now' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    await connected(player)
  })

  it('never reconnects by itself after idle, revoked or denied', async () => {
    for (const reason of ['idle', 'revoked', 'denied']) {
      const { createSession, unmount } = await closeWith(reason === 'idle' ? 1000 : 1008, reason)
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(createSession).toHaveBeenCalledTimes(1)
      unmount()
    }
  })

  it('mints a new session when Reconnect is pressed', async () => {
    const { player, createSession } = await closeWith(1000, 'expired')
    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect' }))
    await connected(player)
    expect(createSession).toHaveBeenCalledTimes(2)
  })

  it('reconnects after the machine stopped and started, without having seen it stopped', async () => {
    const { player, createSession } = await closeWith(1000, 'machine_stopped')
    expect(screen.getByText('The virtual machine stopped.')).toBeInTheDocument()
    await connected(player)
    expect(createSession).toHaveBeenCalledTimes(2)
  })
})

describe('ConsolePlayer input', () => {
  const type = (text: string) => fireEvent.input(screen.getByLabelText('Keyboard'), { target: { value: text } })
  const keysyms = () =>
    FakeConsoleSocket.server.messages.flatMap(message =>
      message.type === 'keyEvent' || message.type === 'qemuExtendedKeyEvent' ? [message.keysym] : []
    )

  it('types text from the on-screen keyboard with Shift', async () => {
    const { player } = renderPlayer({ keyboardLayout: 'us' })
    await connected(player)
    type('P')
    await waitFor(() => expect(keysyms()).toEqual([0xffe1, 0x50, 0x50, 0xffe1]))
  })

  it('names the characters the layout cannot type and types the others', async () => {
    const { player } = renderPlayer({ keyboardLayout: 'us' })
    await connected(player)
    type('€a')
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Not typed, because the keyboard layout has no key for it: €',
        variant: 'warning',
        // It can be part of a password.
        record: false
      })
    )
    await waitFor(() => expect(keysyms()).toEqual([0x61, 0x61]))
    type('b')
    expect(toast).toHaveBeenCalledOnce()
  })

  it('keeps the relative pointer notice while it reconnects', async () => {
    const createSession = vi
      .fn()
      .mockResolvedValueOnce(session({ pointer: 'relative-only' }))
      .mockReturnValue(new Promise(() => undefined))
    const { player } = renderPlayer({ createSession })
    await connected(player)
    act(() => FakeConsoleSocket.last.serverClose(1011, 'upstream_failed'))
    expect(screen.getByText('Reconnecting to the console')).toBeInTheDocument()
    expect(screen.getByText(/reads only relative pointer movement/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText(/reads only relative pointer movement/)).not.toBeInTheDocument()
  })

  it('says when the guest reads only relative pointer movement, except in the mini-player', async () => {
    const createSession = () => Promise.resolve(session({ pointer: 'relative-only' }))
    const text = /reads only relative pointer movement/
    const inline = renderPlayer({ createSession })
    await connected(inline.player)
    expect(screen.getByText(text)).toBeInTheDocument()
    inline.unmount()
    const mini = renderPlayer({ createSession, variant: 'mini' })
    await connected(mini.player)
    expect(screen.queryByText(text)).not.toBeInTheDocument()
  })
})

describe('ConsolePlayer clipboard panel', () => {
  it('leaves the browser clipboard alone and shows received text while sync is off', async () => {
    window.localStorage.setItem(consoleClipboardSyncKey, 'off')
    const readText = vi.fn().mockResolvedValue('secret')
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText, writeText } })
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: () => Promise.resolve({ state: 'granted' }) }
    })
    const { player } = renderPlayer()
    await connected(player)
    // eslint-disable-next-line testing-library/no-node-access -- noVNC's canvas has no role.
    fireEvent.focus(player().querySelector('canvas')!)
    FakeConsoleSocket.server.sendServerCutText('from the guest')
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    expect(await screen.findByText('from the guest')).toBeInTheDocument()
    expect(readText).not.toHaveBeenCalled()
    expect(writeText).not.toHaveBeenCalled()
  })

  it('keeps the clipboards the same until sync is switched off', async () => {
    const { player } = renderPlayer()
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    const sync = await screen.findByRole('switch', { name: 'Sync clipboards' })
    expect(sync).toBeChecked()
    fireEvent.click(sync)
    expect(sync).not.toBeChecked()
    expect(window.localStorage.getItem(consoleClipboardSyncKey)).toBe('off')
  })

  it('reads the clipboard state again while the panel is open', async () => {
    const onRefreshClipboard = vi.fn().mockResolvedValue(undefined)
    const { player } = renderPlayer({ onRefreshClipboard })
    await connected(player)
    expect(onRefreshClipboard).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    await waitFor(() => expect(onRefreshClipboard).toHaveBeenCalled())
  })
})

describe('ConsolePlayer in fullscreen', () => {
  const setFullscreen = (element: Element | null) => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: element })
    fireEvent(document, new Event('fullscreenchange'))
  }

  afterEach(() => setFullscreen(null))

  it('replaces the bar with a floating one that starts folded', async () => {
    const { player } = renderPlayer()
    await connected(player)
    setFullscreen(player())
    expect(screen.getByRole('group', { name: 'Fullscreen console controls' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Exit fullscreen' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send keys' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show the controls' }))
    expect(screen.getByRole('button', { name: 'Send keys' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeInTheDocument()
  })

  it('opens its panels inside the fullscreen element', async () => {
    const { player } = renderPlayer()
    await connected(player)
    setFullscreen(player())
    fireEvent.click(screen.getByRole('button', { name: 'Show the controls' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send keys' }))
    expect(player()).toContainElement(await screen.findByRole('button', { name: 'Ctrl+Alt+Del' }))
    fireEvent.click(screen.getByRole('button', { name: 'Picture and connection' }))
    expect(player()).toContainElement(await screen.findByRole('radio', { name: '1:1' }))
  })

  it('opens them over the screen otherwise, which stays in use beside them, one at a time', async () => {
    const { player } = renderPlayer()
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Send keys' }))
    const panel = await screen.findByRole('dialog', { name: 'Send keys' })
    expect(player()).toContainElement(panel)
    expect(panel).not.toHaveAttribute('aria-modal')
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    expect(await screen.findByRole('dialog', { name: 'Clipboard' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ctrl+Alt+Del' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('ConsolePlayer automation', () => {
  it('tells that a workflow uses the machine', async () => {
    const { player } = renderPlayer({ automation: { active: true, viewerInput: 'allow' } })
    await connected(player)
    expect(screen.getByText('A workflow uses this virtual machine.')).toBeInTheDocument()
    expect(screen.queryByText('View only')).not.toBeInTheDocument()
  })

  it('pauses local input while the automation blocks it', async () => {
    const { player } = renderPlayer({ automation: { active: true, viewerInput: 'block' } })
    await connected(player)
    expect(
      screen.getByText(
        'A workflow uses this virtual machine. Keyboard and pointer input are paused until its run ends.'
      )
    ).toBeInTheDocument()
    expect(screen.getByText('View only')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send keys' })).toBeDisabled()
  })

  it('links to the runs only for a viewer who has a page of them, and leaves fullscreen for it', async () => {
    const automation = { active: true, viewerInput: 'block' } as const
    const { player, unmount } = renderPlayer({ automation })
    await connected(player)
    expect(screen.queryByRole('link', { name: 'View runs' })).not.toBeInTheDocument()
    unmount()

    const onStopAutomation = vi.fn().mockResolvedValue(undefined)
    const stoppable = renderPlayer({ automation, onStopAutomation })
    await connected(stoppable.player)
    fireEvent.click(screen.getByRole('button', { name: 'Stop workflow' }))
    expect(onStopAutomation).toHaveBeenCalledOnce()
    stoppable.unmount()

    const automationHref = pagePath('/machines/vm/[hostId]/[uuid]/workflows', { hostId: 'lab', uuid: 'web' })
    const linked = renderPlayer({ automation, automationHref })
    await connected(linked.player)
    const link = screen.getByRole('link', { name: 'View runs' })
    expect(link).toHaveAttribute('href', '/machines/vm/lab/web/workflows')

    const exitFullscreen = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: linked.player() })
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exitFullscreen })
    try {
      link.addEventListener('click', event => event.preventDefault())
      fireEvent.click(link)
      expect(exitFullscreen).toHaveBeenCalledOnce()
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement')
      Reflect.deleteProperty(document, 'exitFullscreen')
    }
  })

  it('says in the mini-player why input does nothing', async () => {
    const { player } = renderPlayer({ variant: 'mini', automation: { active: true, viewerInput: 'block' } })
    await connected(player)
    expect(screen.getByText('Input paused by a workflow')).toBeInTheDocument()
  })

  it('shows no banner without an automation', async () => {
    const { player } = renderPlayer({ automation: { active: false, viewerInput: 'allow' } })
    await connected(player)
    expect(screen.queryByText(/A workflow uses/)).not.toBeInTheDocument()
  })
})

describe('ConsolePlayer streaming settings', () => {
  const choose = async (name: string) => {
    if (!screen.queryByRole('radio', { name }))
      fireEvent.click(screen.getByRole('button', { name: 'Picture and connection' }))
    const option = await screen.findByRole('radio', { name })
    fireEvent.click(option)
    return option
  }

  it('stores the scaling mode', async () => {
    const { player } = renderPlayer()
    await connected(player)
    expect(await choose('1:1')).toBeChecked()
    expect(window.localStorage.getItem(consoleScalingKey)).toBe('native')
  })

  it('asks the guest for its size in Resize guest mode', async () => {
    const { player } = renderPlayer()
    await connected(player)
    await choose('Resize guest')
    expect(window.localStorage.getItem(consoleScalingKey)).toBe('resize')
  })

  it('offers Resize guest only with control and without an automation', async () => {
    const { player } = renderPlayer({ automation: { active: true, viewerInput: 'allow' } })
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Picture and connection' }))
    const option = await screen.findByRole('radio', { name: 'Resize guest' })
    fireEvent.click(option)
    expect(option).not.toBeChecked()
  })

  it('uses the stored choices', async () => {
    window.localStorage.setItem(consoleScalingKey, 'native')
    window.localStorage.setItem(consoleQualityKey, 'balanced')
    const { player } = renderPlayer()
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Picture and connection' }))
    expect(await screen.findByRole('radio', { name: '1:1' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Balanced' })).toBeChecked()
  })

  it('asks the server of an open console for stronger compression', async () => {
    const { player } = renderPlayer()
    await connected(player)
    // The compression pseudo-encodings are -256 (none) to -247 (strongest).
    const levels = () =>
      FakeConsoleSocket.server.messages.flatMap(message =>
        message.type === 'setEncodings'
          ? message.encodings.filter(id => id >= -256 && id <= -247).map(id => id + 256)
          : []
      )
    await waitFor(() => expect(levels().at(-1)).toBe(1))
    await choose('Bandwidth saver')
    await waitFor(() => expect(levels().at(-1)).toBe(6))
    expect(window.localStorage.getItem(consoleQualityKey)).toBe('bandwidth-saver')
  })

  it('asks for the video quality of the preset, and for none with exact pictures', async () => {
    const { player } = renderPlayer()
    await connected(player)
    // The quality pseudo-encodings are -32 (lowest) to -23 (highest).
    const quality = () =>
      FakeConsoleSocket.server.messages
        .flatMap(message => (message.type === 'setEncodings' ? message.encodings : []))
        .findLast(id => id >= -32 && id <= -23)
    await waitFor(() => expect(quality()).toBe(-25))
    await choose('Bandwidth saver')
    await waitFor(() => expect(quality()).toBe(-29))
    await choose('Exact')
    await waitFor(() => expect(quality()).toBe(-23))
  })

  it('says what the way to the machine does to the picture', async () => {
    const { player } = renderPlayer({ pictureNote: 'No video here.' })
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Picture and connection' }))
    expect(await screen.findByText('No video here.')).toBeInTheDocument()
  })
})

describe('ConsolePlayer toolbar', () => {
  it('links to the full page', async () => {
    const { player } = renderPlayer({
      fullPageHref: pagePath('/viewer/vm/[hostId]/[uuid]', { hostId: 'local', uuid: 'abc' })
    })
    await connected(player)
    expect(screen.getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/viewer/vm/local/abc')
  })
})

describe('ConsolePlayer on a phone', () => {
  beforeEach(() => stubViewport('phone'))
  const more = () => fireEvent.click(screen.getByRole('button', { name: 'More controls' }))

  it('keeps the keyboard and the clipboard at hand and everything else in a menu with a way back', async () => {
    const { player } = renderPlayer({
      fullPageHref: pagePath('/viewer/vm/[hostId]/[uuid]', { hostId: 'local', uuid: 'abc' })
    })
    await connected(player)
    const bar = within(screen.getByRole('group', { name: 'Screen controls' }))
    expect(bar.getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual([
      'Keyboard',
      'Clipboard',
      'More controls'
    ])
    more()
    const menu = within(await screen.findByRole('dialog', { name: 'Screen controls' }))
    expect(menu.getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/viewer/vm/local/abc')
    fireEvent.click(menu.getByRole('button', { name: 'Picture and connection' }))
    expect(await screen.findByRole('radiogroup', { name: 'Quality' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the controls' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
    expect(player()).toHaveAttribute('data-state', 'disconnected')
  })

  it('adds the keys that the keyboard of a phone lacks while a person types', async () => {
    const { player } = renderPlayer()
    await connected(player)
    const input = screen.getByLabelText('Keyboard', { selector: 'input' })
    expect(screen.queryByRole('toolbar', { name: 'Keys for the machine' })).not.toBeInTheDocument()
    fireEvent.focus(input)
    const keys = within(screen.getByRole('toolbar', { name: 'Keys for the machine' }))
    fireEvent.click(keys.getByRole('button', { name: 'Ctrl' }))
    expect(keys.getByRole('button', { name: 'Ctrl' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.input(input, { target: { value: 'c' } })
    expect(keys.getByRole('button', { name: 'Ctrl' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.blur(input)
    expect(screen.queryByRole('toolbar', { name: 'Keys for the machine' })).not.toBeInTheDocument()
  })
})

describe('ConsolePlayer asked to connect from beside it', () => {
  it('opens a console that is closed, and leaves an open one alone', async () => {
    const createSession = vi.fn(() => Promise.resolve(session()))
    const player = (connectRequest: number) => (
      <TooltipProvider>
        <ConsolePlayer
          createSession={createSession}
          machineRunning
          clipboard={{ state: 'agent-connected', reason: null }}
          capabilities={{ control: true, clipboard: true }}
          connectRequest={connectRequest}
        />
      </TooltipProvider>
    )
    const region = () => screen.getByRole('region', { name: 'Virtual machine console' })
    const { rerender } = render(player(0))
    await connected(region)
    rerender(player(1))
    expect(createSession).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(region()).toHaveAttribute('data-state', 'disconnected')
    rerender(player(2))
    await connected(region)
    expect(createSession).toHaveBeenCalledTimes(2)
  })
})

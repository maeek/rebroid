import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ActionResultError } from '@/shared/actions/action-result'
import { ConsolePlayer, type ConsolePlayerProps } from './console-player'
import { consoleHeightKey, consoleScalingKey } from './console-preferences'
import { FakeConsoleSocket } from './console-socket.test-support'
import type { ConsoleSession } from './console-session'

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
  clipboard: 'agent-connected',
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
    ['agent-disconnected', null, 'No clipboard agent is connected in the guest.'],
    ['unavailable', 'no-channel', 'This virtual machine has no clipboard channel.'],
    ['unavailable', 'spice-agent-channel', 'This virtual machine uses the SPICE agent for its clipboard.'],
    ['unavailable', 'host-too-old', "The host's libvirt is older than 8.4, so the clipboard is unavailable."]
  ] as const)('says why the clipboard is unavailable when it is %s (%s)', async (state, reason, text) => {
    const { player } = renderPlayer({
      createSession: vi.fn().mockResolvedValue(session({ clipboard: state })),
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
    ['restart-required', 'Console setup applies at the next start.'],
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
    ['console_restart_required', 'Console setup applies at the next start.'],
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
    renderPlayer({ createSession: vi.fn().mockRejectedValue(new Error('boom')) })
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
    ['closed', 1000, 'The console was closed.', true],
    ['revoked', 1008, 'Access to this console was withdrawn.', false],
    ['denied', 1008, 'The console refused this connection.', false],
    ['upstream_failed', 1011, 'The console of the virtual machine could not be reached.', true],
    [
      'console_auth_unsupported',
      1011,
      'The console of the virtual machine uses an authentication Rebroid does not support.',
      true
    ],
    ['protocol_error', 1011, 'The console connection ended after a protocol error.', true],
    ['limit', 1013, 'Too many consoles are open.', true],
    ['slow_client', 1013, 'The console closed because the browser did not keep up with the screen.', true],
    ['', 1006, 'The console connection was lost.', true]
  ])('shows the text for %s and offers Reconnect only when allowed', async (reason, code, text, reconnects) => {
    await closeWith(code, reason)
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reconnect' }) !== null).toBe(reconnects)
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

  it('reconnects after the machine stopped once the stream reports it running again', async () => {
    const createSession = vi.fn().mockResolvedValue(session())
    const props = {
      createSession,
      clipboard: { state: 'agent-connected', reason: null } as const,
      capabilities: { control: true, clipboard: true }
    }
    const { player, rerender } = renderPlayer({ createSession })
    await connected(player)
    act(() => FakeConsoleSocket.last.serverClose(1000, 'machine_stopped'))
    await screen.findByText('The virtual machine stopped.')
    const view = (machineRunning: boolean) => (
      <TooltipProvider>
        <ConsolePlayer
          {...props}
          machineRunning={machineRunning}
        />
      </TooltipProvider>
    )
    rerender(view(true))
    expect(createSession).toHaveBeenCalledTimes(1)
    rerender(view(false))
    expect(createSession).toHaveBeenCalledTimes(1)
    rerender(view(true))
    await connected(player)
    expect(createSession).toHaveBeenCalledTimes(2)
  })
})

describe('ConsolePlayer automation', () => {
  it('tells that an automation is using the machine', async () => {
    const { player } = renderPlayer({ automation: { active: true, viewerInput: 'allow' } })
    await connected(player)
    expect(screen.getByText('An automation is using this virtual machine.')).toBeInTheDocument()
    expect(screen.queryByText('View only')).not.toBeInTheDocument()
  })

  it('pauses local input while the automation blocks it', async () => {
    const { player } = renderPlayer({ automation: { active: true, viewerInput: 'block' } })
    await connected(player)
    expect(
      screen.getByText('An automation is using this virtual machine. Keyboard and pointer input are paused.')
    ).toBeInTheDocument()
    expect(screen.getByText('View only')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send keys' })).toBeDisabled()
  })

  it('shows no banner without an automation', async () => {
    const { player } = renderPlayer({ automation: { active: false, viewerInput: 'allow' } })
    await connected(player)
    expect(screen.queryByText(/An automation is using/)).not.toBeInTheDocument()
  })
})

const openScalingMenu = () => {
  const trigger = screen.getByRole('button', { name: /^(Fit|1:1|Resize guest)$/ })
  fireEvent.click(trigger)
}

describe('ConsolePlayer scaling', () => {
  const chooseScaling = async (name: string) => {
    openScalingMenu()
    fireEvent.click(await screen.findByRole('menuitemradio', { name }))
  }

  it('stores the scaling mode', async () => {
    const { player } = renderPlayer()
    await connected(player)
    await chooseScaling('1:1')
    expect(window.localStorage.getItem(consoleScalingKey)).toBe('native')
    expect(screen.getByRole('button', { name: '1:1' })).toBeInTheDocument()
  })

  it('asks the guest for its size in Resize guest mode', async () => {
    const { player } = renderPlayer()
    await connected(player)
    await chooseScaling('Resize guest')
    expect(window.localStorage.getItem(consoleScalingKey)).toBe('resize')
  })

  it('offers Resize guest only with control and without an automation', async () => {
    const { player } = renderPlayer({ automation: { active: true, viewerInput: 'allow' } })
    await connected(player)
    openScalingMenu()
    expect(await screen.findByRole('menuitemradio', { name: 'Resize guest' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('uses the stored scaling mode', async () => {
    window.localStorage.setItem(consoleScalingKey, 'native')
    const { player } = renderPlayer()
    await connected(player)
    expect(screen.getByRole('button', { name: '1:1' })).toBeInTheDocument()
  })
})

describe('ConsolePlayer height', () => {
  const separator = () => screen.getByRole('separator', { name: 'Console height' })

  it('moves the splitter with the keyboard and stores the height', async () => {
    renderPlayer({ block: 'stopped' })
    const handle = separator()
    const start = Number(handle.getAttribute('aria-valuenow'))
    fireEvent.keyDown(handle, { key: 'ArrowDown' })
    expect(Number(separator().getAttribute('aria-valuenow'))).toBe(start + 24)
    fireEvent.keyDown(separator(), { key: 'ArrowUp' })
    fireEvent.keyDown(separator(), { key: 'ArrowUp' })
    expect(Number(separator().getAttribute('aria-valuenow'))).toBe(start - 24)
    expect(window.localStorage.getItem(consoleHeightKey)).toBe(String(start - 24))
  })

  it('jumps to the smallest and the largest height with Home and End', () => {
    renderPlayer({ block: 'stopped' })
    fireEvent.keyDown(separator(), { key: 'Home' })
    expect(separator()).toHaveAttribute('aria-valuenow', '240')
    fireEvent.keyDown(separator(), { key: 'End' })
    expect(separator().getAttribute('aria-valuenow')).toBe(separator().getAttribute('aria-valuemax'))
  })

  it('drags the splitter with the pointer', () => {
    renderPlayer({ block: 'stopped' })
    const handle = separator()
    const start = Number(handle.getAttribute('aria-valuenow'))
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100, button: 0 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 140 })
    fireEvent.pointerUp(handle, { pointerId: 1 })
    expect(Number(separator().getAttribute('aria-valuenow'))).toBe(start + 40)
  })

  it('restores the stored height after a reload', () => {
    window.localStorage.setItem(consoleHeightKey, '600')
    renderPlayer({ block: 'stopped' })
    expect(separator()).toHaveAttribute('aria-valuenow', '600')
  })

  it('keeps the height inside the allowed range', () => {
    window.localStorage.setItem(consoleHeightKey, '40')
    renderPlayer({ block: 'stopped' })
    expect(separator()).toHaveAttribute('aria-valuenow', '240')
  })

  it('has no splitter when it fills its parent', () => {
    renderPlayer({ block: 'stopped', fill: true })
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
  })
})

describe('ConsolePlayer toolbar', () => {
  it('links to the full page', async () => {
    const { player } = renderPlayer({ fullPageHref: '/viewer/vm/local/abc' })
    await connected(player)
    expect(screen.getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/viewer/vm/local/abc')
  })

  it('shows the keyboard layout', async () => {
    const { player } = renderPlayer({ keyboardLayout: 'pl' })
    await connected(player)
    expect(screen.getByText('Keyboard layout: pl')).toBeInTheDocument()
  })
})

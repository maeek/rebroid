import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { stubViewport } from '@/shared/testing/viewport'
import { ConsolePlayer, type ConsolePlayerProps } from './console-player'
import { FakeConsoleSocket } from './console-socket.test-support'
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
})

describe('ConsolePlayer streaming settings', () => {
  it('offers Resize guest only with control and without an automation', async () => {
    const { player } = renderPlayer({ automation: { active: true, viewerInput: 'allow' } })
    await connected(player)
    fireEvent.click(screen.getByRole('button', { name: 'Picture and connection' }))
    const option = await screen.findByRole('radio', { name: 'Resize guest' })
    fireEvent.click(option)
    expect(option).not.toBeChecked()
  })
})

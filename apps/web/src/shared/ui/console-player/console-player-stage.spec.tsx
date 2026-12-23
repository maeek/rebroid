import type { ComponentProps } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConsolePlayer, type ConsolePlayerProps } from './console-player'
import { FakeConsoleSocket } from './console-socket.test-support'
import type { ScreenStage } from '@/shared/ui/screen-stage/screen-stage'

type StageProps = ComponentProps<typeof ScreenStage>
const seen = vi.hoisted(() => ({ stage: null as unknown, painted: false }))
const stage = () => seen.stage as StageProps
const picture = { image: {} as HTMLCanvasElement, rect: { x: 0, y: 0, width: 1, height: 1 } }

vi.mock('@/shared/ui/screen-stage/screen-stage', () => ({
  ScreenStage: (props: StageProps) => {
    seen.stage = props
    return props.mood === 'live' ? null : <div>{props.children}</div>
  }
}))
vi.mock('@/shared/ui/screen-stage/held-picture', () => ({
  holdPicture: () => picture,
  findsPicture: async () => seen.painted
}))

const player = (props: Partial<ConsolePlayerProps>) => (
  <TooltipProvider>
    <ConsolePlayer
      createSession={async () => ({
        url: 'wss://rebroid.test/console/vm/sessions/5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f',
        capabilities: { control: true, clipboard: true },
        pointer: 'tablet'
      })}
      machineRunning
      clipboard={{ state: 'agent-connected', reason: null }}
      capabilities={{ control: true, clipboard: true }}
      {...props}
    />
  </TooltipProvider>
)

const connected = () =>
  waitFor(
    () =>
      expect(screen.getByRole('region', { name: 'Virtual machine console' })).toHaveAttribute(
        'data-state',
        'connected'
      ),
    { timeout: 3000 }
  )

const live = () => waitFor(() => expect(stage().mood).toBe('live'), { timeout: 3000 })

beforeEach(() => {
  seen.painted = true
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number
      ) {}
    }
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    new Proxy({}, { get: (_target, property) => (property === 'canvas' ? undefined : () => ({ data: [] })) }) as never
  )
  FakeConsoleSocket.reset()
  vi.stubGlobal('WebSocket', FakeConsoleSocket)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ConsolePlayer stage', () => {
  it('opens onto the first picture', async () => {
    render(player({}))
    await live()
    expect(screen.getByRole('region', { name: 'Virtual machine console' })).toHaveAttribute('data-state', 'connected')
  })

  it('shows the screen of a running machine soon, even when it stays black', async () => {
    seen.painted = false
    render(player({}))
    await connected()
    expect(stage().mood).toBe('tuning')
    await live()
    expect(screen.queryByRole('button', { name: 'Show the screen' })).not.toBeInTheDocument()
  })

  it('waits for the first picture of a machine that just started, unless the person wants to look', async () => {
    seen.painted = false
    const { rerender } = render(player({ block: 'stopped', machineRunning: false }))
    expect(stage().mood).toBe('asleep')
    rerender(player({ block: null }))
    await connected()
    fireEvent.click(await screen.findByRole('button', { name: 'Show the screen' }))
    expect(stage().mood).toBe('live')
  })

  it('keeps the last picture under a lost connection', async () => {
    render(player({}))
    await live()
    act(() => FakeConsoleSocket.last.serverClose(1006, ''))
    expect(stage()).toMatchObject({ mood: 'tuning', picture })
  })

  it("shows the machine's emblem whenever there is no picture, except in the mini-player", async () => {
    const { rerender } = render(player({ icon: 'ubuntu' }))
    await live()
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(stage()).toMatchObject({ mood: 'adrift', emblem: 'ubuntu' })
    rerender(player({ icon: 'ubuntu', variant: 'mini' }))
    expect(stage().emblem).toBeNull()
  })

  it.each(['revoked', 'denied'])('keeps nothing of the screen once access is %s', async reason => {
    render(player({}))
    await live()
    act(() => FakeConsoleSocket.last.serverClose(1008, reason))
    expect(stage().mood).toBe('lost')
    expect(stage().picture).toBeNull()
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { sendBff } from '@/lib/http/bff'
import { readyWithinMs } from './stream-frame'
import { streamClipboardSendKey } from './stream-preferences'
import { WorkspaceScreen, type WorkspaceScreenProps } from './workspace-screen'

vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))
vi.mock('@/hooks/use-desktop-viewport', () => ({ useDesktopViewport: vi.fn() }))
vi.mock('@/shared/ui/screen-stage/screen-stage', () => ({
  ScreenStage: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}))

/** The page is sandboxed, so its origin has no name. */
const sandboxedOrigin = 'null'
const framePath = '/w/ws-1/'
const ticketOf = (number: number) => String(number).padStart(43, 'T')

/** Every mint gives another ticket, as the orchestrator does. */
const mint = ({ control = true, clipboard = true, uploads = true, downloads = false } = {}) => {
  let minted = 0
  vi.mocked(sendBff).mockImplementation(async () => {
    minted += 1
    return {
      framePath,
      ticket: ticketOf(minted),
      rights: { control },
      offers: { clipboard, uploads, downloads },
      expiresAt: '2026-01-01T00:00:00.000Z'
    }
  })
}

const props: WorkspaceScreenProps = { workspaceId: 'ws-1', name: 'Research', canControl: true, running: true }
const queryClient = new QueryClient()
const element = (overrides: Partial<WorkspaceScreenProps> = {}) => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <WorkspaceScreen
        {...props}
        {...overrides}
      />
    </TooltipProvider>
  </QueryClientProvider>
)

const pass = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
const iframe = () => screen.queryByTitle<HTMLIFrameElement>('Research, live screen')
const player = () => screen.getByRole('region', { name: 'Screen of Research' })

/** What the console posts to the frame that is there now. */
const listen = () => vi.spyOn(iframe()!.contentWindow!, 'postMessage').mockImplementation(() => undefined)
const say = (data: unknown, { origin = sandboxedOrigin, source = iframe()!.contentWindow as Window | null } = {}) =>
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { origin, source, data }))
  })

/** Mounts the screen and brings it to its first picture. */
const show = async (overrides: Partial<WorkspaceScreenProps> = {}) => {
  const view = render(element(overrides))
  await pass(0)
  const posted = listen()
  await say({ type: 'ready' })
  await say({ type: 'connected' })
  return { ...view, posted }
}

beforeEach(() => {
  queryClient.clear()
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
  vi.mocked(useDesktopViewport).mockReturnValue(true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  window.localStorage.clear()
  mint()
})
afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard')
  Reflect.deleteProperty(navigator, 'permissions')
})

describe('the connection of a stream', () => {
  it('opens nothing while the workspace does not run, and connects once it does', async () => {
    const view = render(element({ running: false }))
    await pass(60_000)
    expect(sendBff).not.toHaveBeenCalled()
    expect(screen.getByText('The container is not running.')).toBeInTheDocument()
    view.rerender(element())
    await pass(0)
    expect(iframe()).not.toBeNull()
  })

  it('says that the screen did not load, and connects when the person comes back to the tab', async () => {
    render(element())
    await pass(0)
    await pass(readyWithinMs)
    expect(screen.getByText('The screen could not be loaded.')).toBeInTheDocument()

    await pass(500)
    expect(sendBff).toHaveBeenCalledTimes(2)
    await pass(readyWithinMs)
    // Unused tickets count as open screens for a minute, so it asks less often now.
    await pass(30_000)
    expect(sendBff).toHaveBeenCalledTimes(2)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await pass(0)
    expect(sendBff).toHaveBeenCalledTimes(3)
    listen()
    await say({ type: 'ready' })
    await say({ type: 'connected' })
    expect(player()).toHaveAttribute('data-state', 'live')
  })
})

describe('the clipboard of this device', () => {
  const readText = vi.fn<() => Promise<string>>()
  const sent = (posted: ReturnType<typeof listen>) =>
    posted.mock.calls.map(([message]) => message).filter(message => (message as { type: string }).type === 'clipboard')
  const focusScreen = async () => {
    await say({ type: 'focused' })
    await pass(0)
  }
  /** Chromium answers this query. Firefox and Safari do not know the permission. */
  const browser = (query: () => Promise<{ state: string }>) => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: vi.fn(), readText } })
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query } })
  }

  beforeEach(() => {
    readText.mockReset().mockResolvedValue('copied elsewhere')
    browser(async () => ({ state: 'granted' }))
  })

  it('remembers the choice and sends a text once', async () => {
    window.localStorage.setItem(streamClipboardSendKey, 'on')
    const { posted } = await show()
    await focusScreen()
    await focusScreen()
    readText.mockResolvedValue('')
    await focusScreen()
    readText.mockRejectedValue(new DOMException('', 'NotAllowedError'))
    await focusScreen()
    readText.mockResolvedValue('another')
    await focusScreen()
    expect(sent(posted)).toEqual([
      { type: 'clipboard', text: 'copied elsewhere' },
      { type: 'clipboard', text: 'another' }
    ])
  })
})

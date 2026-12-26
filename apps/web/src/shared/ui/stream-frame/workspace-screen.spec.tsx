import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { PinnedConsoleContext, type DockedConsole } from '@/shared/ui/console-player/pinned-console-context'
import { renderWithLocale } from '@/test/i18n'
import { withIntl } from '@/test/intl-provider'
import { readyWithinMs } from './stream-frame'
import { streamClipboardKey, streamClipboardSendKey, streamQualityKey } from './stream-preferences'
import { WorkspaceScreen, type WorkspaceScreenProps } from './workspace-screen'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/hooks/use-desktop-viewport', () => ({ useDesktopViewport: vi.fn() }))
vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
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
const refuse = (status: number, messageKey?: string) =>
  vi.mocked(sendBff).mockRejectedValue(
    new ActionResultError({
      message: 'Failed',
      messageKey: messageKey as never,
      code: 'conflict',
      status,
      requestId: 'req-1'
    })
  )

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
const opened = (posted: ReturnType<typeof listen>) =>
  posted.mock.calls.filter(([message]) => (message as { type: string }).type === 'open')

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
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('the frame of a stream', () => {
  it('gets the ticket after its page is ready, once, and never in an address', async () => {
    render(element())
    await pass(0)
    const posted = listen()
    expect(iframe()).toHaveAttribute('src', framePath)
    expect(posted).not.toHaveBeenCalled()

    await say({ type: 'ready' })
    expect(opened(posted)).toEqual([
      [
        {
          type: 'open',
          ticket: ticketOf(1),
          options: { bitrate: 4, framerate: 30, encoder: 'jpeg', volume: 1, muted: false }
        },
        '*'
      ]
    ])
    expect(document.documentElement.outerHTML).not.toContain(ticketOf(1))
    expect(window.location.href).not.toContain(ticketOf(1))
  })

  it('has an origin of its own, and may neither read nor write the clipboard by itself', async () => {
    window.localStorage.setItem(streamClipboardSendKey, 'on')
    await show()
    expect(iframe()).toHaveAttribute('sandbox', 'allow-scripts allow-pointer-lock')
    expect(iframe()).toHaveAttribute('allow', 'fullscreen *; autoplay *')
  })

  it('hears nobody but the frame, while a sandboxed page is in it', async () => {
    render(element())
    await pass(0)
    const posted = listen()
    await say({ type: 'ready' }, { origin: 'https://rebroid.test' })
    await say({ type: 'ready' }, { origin: window.location.origin })
    await say({ type: 'ready' }, { source: window })
    await say({ type: 'ready' }, { source: null })
    expect(posted).not.toHaveBeenCalled()
    expect(player()).toHaveAttribute('data-state', 'connecting')
    await say({ type: 'ready' })
    expect(opened(posted)).toHaveLength(1)
  })

  it('takes another ticket when its page loads again', async () => {
    const { posted } = await show()
    await say({ type: 'ready' })
    expect(opened(posted)).toHaveLength(1)
    await pass(500)
    expect(sendBff).toHaveBeenCalledTimes(2)
    const next = listen()
    await say({ type: 'ready' })
    expect(opened(next)[0][0]).toMatchObject({ ticket: ticketOf(2) })
  })
})

describe('the connection of a stream', () => {
  it('waits for the first picture, or shows the screen on request', async () => {
    render(element())
    await pass(0)
    listen()
    await say({ type: 'ready' })
    expect(player()).toHaveAttribute('data-state', 'waiting')
    fireEvent.click(screen.getByRole('button', { name: 'Show the screen' }))
    expect(player()).toHaveAttribute('data-state', 'live')
  })

  it.each(['connection_lost', 'upstream_failed', 'unverified', 'slow_client', 'closed'])(
    'connects again by itself after %s and tells the caller',
    async reason => {
      const onEnded = vi.fn()
      await show({ onEnded })
      await say({ type: 'ended', reason })
      expect(onEnded).toHaveBeenCalledExactlyOnceWith(reason)
      expect(player()).toHaveAttribute('data-state', 'reconnecting')
      await pass(500)
      expect(sendBff).toHaveBeenCalledTimes(2)
    }
  )

  it.each([
    ['idle', 'The screen was closed because it was not used.', true],
    ['expired', 'The screen was closed at its time limit.', true],
    ['limit', 'Too many container screens are open. Close one and try again.', true],
    ['client_failed', 'The screen player could not be loaded.', true],
    ['revoked', 'You no longer have access to this screen.', false],
    ['denied', 'Rebroid refused to open this screen.', false]
  ])('stays closed after %s', async (reason, text, offersReconnect) => {
    await show()
    await say({ type: 'ended', reason })
    await pass(60_000)
    expect(sendBff).toHaveBeenCalledOnce()
    expect(iframe()).toBeNull()
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reconnect' }) !== null).toBe(offersReconnect)
  })

  it('asks once more after the container stopped, and leaves it at the answer', async () => {
    await show()
    refuse(409, 'errors.orchestrator.workspace_not_running')
    await say({ type: 'ended', reason: 'machine_stopped' })
    expect(screen.getByText('The container stopped.')).toBeInTheDocument()
    await pass(500)
    await pass(120_000)
    expect(sendBff).toHaveBeenCalledTimes(2)
    expect(screen.getByText('The container is not running.')).toBeInTheDocument()
  })

  it.each([
    [
      429,
      'errors.orchestrator.workspace_session_limit',
      'Too many container screens are open. Close one and try again.'
    ],
    [409, 'errors.orchestrator.workspace_relay_unavailable', 'The stream relay is not installed on this server.'],
    [409, 'errors.orchestrator.workspace_not_running', 'The container is not running.'],
    [
      409,
      'errors.containerWorkspaces.streamNeedsHttps',
      'Container screens only work over HTTPS. Open Rebroid at an https:// address.'
    ],
    [409, 'errors.orchestrator.conflict', 'The screen could not be opened.'],
    [403, 'errors.forbidden', 'Your account cannot open the screen of this container.'],
    [404, undefined, 'Containers are turned off.']
  ])('does not retry a mint refused with %s %s', async (status, messageKey, text) => {
    refuse(status, messageKey)
    render(element())
    await pass(0)
    await pass(120_000)
    expect(sendBff).toHaveBeenCalledOnce()
    expect(screen.getByText(text)).toBeInTheDocument()
  })

  it.each([502, 503])('retries a mint that failed with %s', async status => {
    refuse(status, 'errors.containerWorkspaces.accessUpdating')
    render(element())
    await pass(0)
    mint()
    await pass(500)
    expect(sendBff).toHaveBeenCalledTimes(2)
    expect(iframe()).not.toBeNull()
  })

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

  it('disconnects from the toolbar', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    await pass(60_000)
    expect(screen.getByText('The screen is disconnected.')).toBeInTheDocument()
    expect(iframe()).toBeNull()
    expect(sendBff).toHaveBeenCalledOnce()
  })
})

describe('the clipboard of a workspace', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>()
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  })

  it('shows what the container copied as text and leaves the clipboard of the person alone', async () => {
    await show()
    await say({ type: 'clipboard', text: '<img src=x onerror=alert(1)>' })
    expect(writeText).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    await pass(0)
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
  })

  it('writes it once the person turned that on', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    await pass(0)
    fireEvent.click(screen.getByRole('switch', { name: 'Copy from the container' }))
    expect(window.localStorage.getItem(streamClipboardKey)).toBe('on')
    await say({ type: 'clipboard', text: 'copied' })
    expect(writeText).toHaveBeenCalledExactlyOnceWith('copied')
  })

  it('sends text, and says when it was too large', async () => {
    const { posted } = await show()
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    await pass(0)
    fireEvent.change(screen.getByLabelText('Text to send to the container'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send to container' }))
    expect(posted).toHaveBeenCalledWith({ type: 'clipboard', text: 'hello' }, '*')
    await say({ type: 'clipboard_rejected' })
    expect(screen.getByText('Not sent: the text is larger than 380 KiB.')).toBeInTheDocument()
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
  const openPanel = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Clipboard' }))
    await pass(0)
  }
  const sendSwitch = () => screen.queryByRole('switch', { name: "Send this device's clipboard" })

  beforeEach(() => {
    readText.mockReset().mockResolvedValue('copied elsewhere')
    browser(async () => ({ state: 'granted' }))
  })

  it('stays on this device until the person turns that on', async () => {
    const { posted } = await show()
    await focusScreen()
    expect(readText).not.toHaveBeenCalled()
    expect(sent(posted)).toEqual([])
    await openPanel()
    expect(sendSwitch()).not.toBeChecked()
    expect(screen.getByText('Text is sent only when you paste it on the screen or send it below.')).toBeInTheDocument()
  })

  it('goes to the container with the focus once that is on, and stops when it is off', async () => {
    const { posted } = await show()
    await openPanel()
    fireEvent.click(sendSwitch()!)
    await pass(0)
    expect(window.localStorage.getItem(streamClipboardSendKey)).toBe('on')
    // The browser asks its question then. The text waits for the focus.
    expect(readText).toHaveBeenCalledOnce()
    expect(sent(posted)).toEqual([])
    await focusScreen()
    expect(sent(posted)).toEqual([{ type: 'clipboard', text: 'copied elsewhere' }])

    fireEvent.click(sendSwitch()!)
    expect(window.localStorage.getItem(streamClipboardSendKey)).toBe('off')
    readText.mockClear().mockResolvedValue('a password')
    await focusScreen()
    expect(readText).not.toHaveBeenCalled()
    expect(sent(posted)).toHaveLength(1)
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

  it('does not send back what the container copied, and sends an earlier text that was copied again', async () => {
    window.localStorage.setItem(streamClipboardSendKey, 'on')
    window.localStorage.setItem(streamClipboardKey, 'on')
    Object.assign(navigator.clipboard, { writeText: async (text: string) => void readText.mockResolvedValue(text) })
    const { posted } = await show()
    await focusScreen()
    await say({ type: 'clipboard', text: 'from the container' })
    await pass(0)
    await focusScreen()
    expect(sent(posted)).toEqual([{ type: 'clipboard', text: 'copied elsewhere' }])
    readText.mockResolvedValue('copied elsewhere')
    await focusScreen()
    expect(sent(posted)).toHaveLength(2)
  })

  it('has no switch in a browser that asks for every read, and is not read there', async () => {
    browser(() => Promise.reject(new TypeError('clipboard-read')))
    window.localStorage.setItem(streamClipboardSendKey, 'on')
    const { posted } = await show()
    await focusScreen()
    expect(readText).not.toHaveBeenCalled()
    expect(sent(posted)).toEqual([])
    await openPanel()
    expect(screen.getByRole('switch', { name: 'Copy from the container' })).toBeInTheDocument()
    expect(sendSwitch()).toBeNull()
  })

  it('stays on this device for an account without control', async () => {
    mint({ control: false })
    window.localStorage.setItem(streamClipboardSendKey, 'on')
    const { posted } = await show()
    await focusScreen()
    expect(readText).not.toHaveBeenCalled()
    expect(sent(posted)).toEqual([])
    expect(screen.queryByRole('button', { name: 'Clipboard' })).not.toBeInTheDocument()
  })
})

describe('the controls of a stream', () => {
  it('offers a viewer without control nothing that goes to the container', async () => {
    mint({ control: false })
    window.localStorage.setItem(streamClipboardKey, 'on')
    const writeText = vi.fn()
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    await show()
    expect(iframe()).toHaveAttribute('allow', 'fullscreen *; autoplay *')
    expect(screen.getByText('View only')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clipboard' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Upload files' })).not.toBeInTheDocument()
    await say({ type: 'clipboard', text: 'copied' })
    expect(writeText).not.toHaveBeenCalled()
  })

  it('has no clipboard and never touches the one of this device when the workspace shares none', async () => {
    mint({ clipboard: false })
    window.localStorage.setItem(streamClipboardKey, 'on')
    window.localStorage.setItem(streamClipboardSendKey, 'on')
    const clipboard = { read: vi.fn(), readText: vi.fn(async () => 'copied elsewhere'), writeText: vi.fn() }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard })
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: async () => ({ state: 'granted' }) }
    })
    await show()
    await say({ type: 'clipboard', text: 'copied' })
    await say({ type: 'focused' })
    await pass(0)
    for (const use of Object.values(clipboard)) expect(use).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Clipboard' })).toBeNull()
    expect(screen.queryByText('View only')).toBeNull()
    expect(screen.getByRole('button', { name: 'Upload files' })).toBeEnabled()
  })

  it('takes no files when the workspace takes none, also while it connects again', async () => {
    mint({ uploads: false })
    await show()
    expect(screen.queryByRole('button', { name: 'Upload files' })).toBeNull()
    expect(screen.queryByLabelText('Upload files', { selector: 'input' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Clipboard' })).toBeEnabled()
    await say({ type: 'ended', reason: 'connection_lost' })
    expect(screen.queryByRole('button', { name: 'Upload files' })).toBeNull()
  })

  it('changes the quality of the running stream and shows what it carries', async () => {
    const { posted } = await show()
    await say({ type: 'stats', fps: 29.6, latencyMs: null, bandwidthMbps: 3.44 })
    fireEvent.click(screen.getByRole('button', { name: 'Picture and connection' }))
    await pass(1_000)
    expect(screen.getByText('30 frames/s · 3.4 Mbit/s')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Save data' }))
    expect(posted).toHaveBeenCalledWith({ type: 'settings', bitrate: 1.5, framerate: 15, encoder: 'jpeg' }, '*')
    expect(window.localStorage.getItem(streamQualityKey)).toBe('save-data')
  })

  it('mutes the sound', async () => {
    const { posted } = await show()
    fireEvent.click(screen.getByRole('button', { name: 'Sound' }))
    await pass(0)
    fireEvent.click(screen.getByRole('switch', { name: 'Sound' }))
    expect(posted).toHaveBeenCalledWith({ type: 'mute', value: true }, '*')
  })

  it('opens the keyboard of a phone', async () => {
    vi.mocked(useDesktopViewport).mockReturnValue(false)
    const { posted } = await show()
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard' }))
    expect(posted).toHaveBeenCalledWith({ type: 'keyboard' }, '*')
  })

  it('uploads files and says how each one went, also when the stream ends first', async () => {
    const { posted } = await show()
    const files = ['a.txt', 'b.txt', 'c.txt'].map(name => new File(['x'], name))
    fireEvent.change(screen.getByLabelText('Upload files', { selector: 'input' }), { target: { files } })
    expect(posted).toHaveBeenCalledWith({ type: 'upload', files }, '*')
    expect(screen.getByRole('button', { name: 'Uploading 3 files' })).toBeInTheDocument()
    await say({ type: 'uploaded', name: 'a.txt', error: null })
    expect(toast).toHaveBeenLastCalledWith({ title: 'a.txt was uploaded', variant: 'success' })
    await say({ type: 'uploaded', name: 'b.txt', error: 'too_large' })
    expect(toast).toHaveBeenLastCalledWith({
      title: 'b.txt was not uploaded',
      description: 'The file is larger than 64 MiB.',
      variant: 'danger'
    })
    await say({ type: 'ended', reason: 'connection_lost' })
    expect(toast).toHaveBeenLastCalledWith({
      title: 'An upload was interrupted because the connection was lost',
      variant: 'danger'
    })
  })

  it('lists the shared folder, reads it again after an upload and saves a file', async () => {
    mint({ downloads: true })
    vi.mocked(getBff).mockResolvedValue({
      entries: [{ name: 'may.pdf', kind: 'file', bytes: 12, modifiedAt: null }],
      truncated: false
    })
    const { posted } = await show()
    fireEvent.click(screen.getByRole('button', { name: 'Files' }))
    await pass(0)
    expect(getBff).toHaveBeenLastCalledWith('/api/bff/container-workspaces/ws-1/files?path=', expect.any(AbortSignal))
    expect(screen.getByRole('link', { name: 'Download may.pdf' })).toHaveAttribute(
      'href',
      '/api/bff/container-workspaces/ws-1/files/content?path=may.pdf'
    )
    const files = [new File(['x'], 'a.txt')]
    fireEvent.change(screen.getByLabelText('Upload files', { selector: 'input' }), { target: { files } })
    expect(posted).toHaveBeenCalledWith({ type: 'upload', files }, '*')
    await say({ type: 'uploaded', name: 'a.txt', error: null })
    await pass(0)
    expect(getBff).toHaveBeenCalledTimes(2)
  })

  it('says that an upload ended when the container stops first', async () => {
    const { rerender } = await show()
    const files = [new File(['x'], 'a.txt')]
    fireEvent.change(screen.getByLabelText('Upload files', { selector: 'input' }), { target: { files } })
    rerender(element({ running: false }))
    expect(iframe()).toBeNull()
    expect(toast).toHaveBeenLastCalledWith({
      title: 'An upload was interrupted because the connection was lost',
      variant: 'danger'
    })
  })

  it('speaks Polish', async () => {
    refuse(409, 'errors.orchestrator.workspace_not_running')
    renderWithLocale(element(), 'pl')
    await pass(0)
    expect(screen.getByText('Kontener nie jest uruchomiony.')).toBeInTheDocument()
  })
})

describe('the mini-player', () => {
  const provided = (pinnedId?: string) => {
    const context = {
      pinnedId,
      registerConsole: vi.fn<(registration: symbol, docked: DockedConsole) => void>(),
      unregisterConsole: vi.fn(),
      restore: vi.fn()
    }
    const tree = <PinnedConsoleContext.Provider value={context}>{element()}</PinnedConsoleContext.Provider>
    return { context, tree }
  }

  it('keeps the place of the screen open in the page the server sends', () => {
    const Intl = withIntl('en')
    expect(renderToString(<Intl>{provided().tree}</Intl>)).toContain('console-player-skeleton')
  })

  it('registers the screen with its page, and drops it with the page', () => {
    const { context, tree } = provided()
    const view = render(tree)
    const [registration, docked] = context.registerConsole.mock.calls.at(-1)!
    expect(docked).toMatchObject({
      id: 'container-workspace:ws-1',
      name: 'Research',
      viewerHref: '/machines/containers/ws-1',
      canExpand: true
    })
    expect(docked.closedLabel('machine_stopped')).toBe('The container stopped.')
    view.unmount()
    expect(context.unregisterConsole).toHaveBeenCalledWith(registration)
  })

  it('shows only the screen there, at the size it has on its page', async () => {
    const { context, tree } = provided()
    render(tree)
    const [, docked] = context.registerConsole.mock.calls.at(-1)!
    const onPin = vi.fn()
    const onClosure = vi.fn()
    const floats = (floating: boolean) => (
      <TooltipProvider>{docked.render({ floating, onPin: floating ? undefined : onPin, onClosure })}</TooltipProvider>
    )
    const view = render(floats(false))
    await pass(0)
    listen()
    await say({ type: 'ready' })
    vi.spyOn(iframe()!, 'clientWidth', 'get').mockReturnValue(1100)
    vi.spyOn(iframe()!, 'clientHeight', 'get').mockReturnValue(620)
    fireEvent.click(screen.getByRole('button', { name: 'Show in mini-player' }))
    expect(onPin).toHaveBeenCalledOnce()

    view.rerender(floats(true))
    // The move loaded the frame again.
    await say({ type: 'ready' })
    await pass(500)
    const posted = listen()
    await say({ type: 'ready' })
    expect(posted).toHaveBeenLastCalledWith({ type: 'resolution', width: 1100, height: 620 }, '*')
    expect(screen.queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument()

    await say({ type: 'ended', reason: 'idle' })
    expect(onClosure).toHaveBeenLastCalledWith('idle')
  })

  it('offers to bring the screen back while it is pinned', () => {
    const { context, tree } = provided('container-workspace:ws-1')
    render(tree)
    fireEvent.click(screen.getByRole('button', { name: 'Show here' }))
    expect(context.restore).toHaveBeenCalledWith('container-workspace:ws-1')
  })
})

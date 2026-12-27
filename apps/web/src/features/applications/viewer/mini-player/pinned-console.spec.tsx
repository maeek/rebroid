import { useEffect, useLayoutEffect, useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { pagePath } from '@/shared/navigation/path'
import { usePinnedConsole } from '@/shared/ui/console-player/pinned-console-context'
import { usePinnedViewer, type DockedViewer } from './pinned-viewer-context'
import { PinnedViewerProvider } from './pinned-viewer-provider'
import type { DockedConsole } from '@/shared/ui/console-player/pinned-console-context'

vi.mock('@/hooks/use-desktop-viewport', () => ({ useDesktopViewport: vi.fn() }))
vi.mock('@/features/applications/viewer/display/viewer-activity-keepalive', () => ({
  ViewerActivityKeepalive: () => null
}))
const mounts = vi.hoisted(() => ({ count: 0 }))

const ConsoleBody = ({ floating, onPin, onClosure }: Parameters<DockedConsole['render']>[0]) => {
  useEffect(() => {
    mounts.count += 1
  }, [])
  return (
    <div data-testid='console'>
      <span>variant:{floating ? 'mini' : 'inline'}</span>
      {onPin ? <button onClick={onPin}>Pin console</button> : null}
      <button onClick={() => onClosure('machine_stopped')}>Stop machine</button>
    </div>
  )
}

/** A page that docks a console the way a console feature does, through the shared registration. */
const VmPage = () => {
  const { registerConsole, unregisterConsole } = usePinnedConsole()!
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [registration] = useState(() => Symbol('dock'))
  useLayoutEffect(() => {
    if (!element) return
    registerConsole(registration, {
      id: 'vm:lab/u-1',
      name: 'build',
      viewerHref: pagePath('/viewer/vm/[hostId]/[uuid]', { hostId: 'lab', uuid: 'u-1' }),
      canExpand: true,
      element,
      topBar: null,
      closedLabel: closure => (closure === 'machine_stopped' ? 'The virtual machine stopped.' : closure),
      render: state => <ConsoleBody {...state} />
    })
    return () => unregisterConsole(registration)
  }, [element, registerConsole, unregisterConsole, registration])
  return <div ref={setElement} />
}

const DevicePage = () => {
  const viewer = usePinnedViewer()!
  const { register, unregister } = viewer
  const [registration] = useState(() => Symbol('dock'))
  const [dock, setDock] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (!dock) return
    register(registration, {
      appId: 'app-1',
      name: 'Android app',
      runtime: 'r',
      session: { value: { applicationId: 'app-1' } as DockedViewer['session']['value'], requestAt: 1 },
      element: dock,
      surface: {
        id: 'main',
        surfaceId: 'main',
        sessionId: 's',
        kind: 'main',
        name: 'Main',
        src: '/viewer/display?sessionId=s',
        popoutUrl: '/x',
        displaySize: { width: 1, height: 2 }
      },
      frameGeneration: 0,
      displaySize: { width: 1, height: 2 },
      canControl: false,
      canClipboard: false,
      isActive: true,
      keyboardCaptureEnabled: false,
      onDisplaySize: vi.fn(),
      onStreamMetrics: vi.fn(),
      onStreamStatus: vi.fn(),
      onRetry: vi.fn(),
      retrying: false,
      retryError: null
    })
    return () => unregister(registration)
  }, [dock, register, unregister, registration])
  return (
    <>
      <div ref={setDock} />
      <button onClick={() => viewer.minimize('app-1')}>Minimize device</button>
    </>
  )
}

type Route = 'vm' | 'device' | 'other'
const layout = (route: Route) => (
  <TooltipProvider>
    <PinnedViewerProvider>
      {route === 'vm' ? <VmPage /> : null}
      {route === 'device' ? <DevicePage /> : null}
      {route === 'other' ? <h1>Elsewhere</h1> : null}
    </PinnedViewerProvider>
  </TooltipProvider>
)

beforeEach(() => {
  mounts.count = 0
  vi.mocked(useDesktopViewport).mockReturnValue(true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
})

it('keeps the console instance through pin, navigation, return and restore', () => {
  const view = render(layout('vm'))
  const console = screen.getByTestId('console')
  expect(screen.getByText('variant:inline')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Pin console' }))
  expect(screen.getByRole('region', { name: 'build mini-player' })).toContainElement(screen.getByTestId('console'))
  expect(screen.getByTestId('console')).toBe(console)
  expect(screen.getByText('variant:mini')).toBeInTheDocument()

  view.rerender(layout('other'))
  expect(screen.getByTestId('console')).toBe(console)
  view.rerender(layout('vm'))
  fireEvent.click(screen.getByRole('button', { name: 'Restore viewer' }))
  expect(screen.queryByRole('region', { name: 'build mini-player' })).not.toBeInTheDocument()
  expect(screen.getByTestId('console')).toBe(console)
  expect(screen.getByText('variant:inline')).toBeInTheDocument()
  expect(mounts.count).toBe(1)
})

it('moves the console without taking it out where the browser can, so that a frame in it stays loaded', () => {
  const moveBefore = vi.fn(function (this: Element, node: Node) {
    this.append(node)
  })
  Object.defineProperty(Element.prototype, 'moveBefore', { configurable: true, value: moveBefore })
  try {
    render(layout('vm'))
    expect(moveBefore).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Pin console' }))
    expect(moveBefore).toHaveBeenCalledOnce()
    expect(screen.getByRole('region', { name: 'build mini-player' })).toContainElement(screen.getByTestId('console'))
  } finally {
    Reflect.deleteProperty(Element.prototype, 'moveBefore')
  }
})

it('closes the pinned console from the mini-player', () => {
  const view = render(layout('vm'))
  fireEvent.click(screen.getByRole('button', { name: 'Pin console' }))
  view.rerender(layout('other'))
  fireEvent.click(screen.getByRole('button', { name: 'Close mini-player' }))
  expect(screen.queryByTestId('console')).not.toBeInTheDocument()
})

it('drops an unpinned console with its page', () => {
  const view = render(layout('vm'))
  expect(screen.getByTestId('console')).toBeInTheDocument()
  view.rerender(layout('other'))
  expect(screen.queryByTestId('console')).not.toBeInTheDocument()
})

it('shows why a pinned console closed in the mini-player header', () => {
  const view = render(layout('vm'))
  fireEvent.click(screen.getByRole('button', { name: 'Pin console' }))
  view.rerender(layout('other'))
  fireEvent.click(screen.getByRole('button', { name: 'Stop machine' }))
  expect(screen.getByText('The virtual machine stopped.')).toBeInTheDocument()
})

it('lets one viewer of either kind be pinned, replacing the other', () => {
  const view = render(
    <TooltipProvider>
      <PinnedViewerProvider>
        <DevicePage />
        <VmPage />
      </PinnedViewerProvider>
    </TooltipProvider>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Minimize device' }))
  expect(screen.getByRole('region', { name: 'Android app mini-player' })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Pin console' }))
  expect(screen.getByRole('region', { name: 'build mini-player' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Android app mini-player' })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Minimize device' }))
  expect(screen.getByRole('region', { name: 'Android app mini-player' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'build mini-player' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Pin console' })).toBeInTheDocument()
  view.unmount()
})

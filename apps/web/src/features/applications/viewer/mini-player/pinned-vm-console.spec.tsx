import { useLayoutEffect, useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { VmDockedConsole } from '@/features/virtual-machines/console/vm-docked-console'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { usePinnedViewer, type DockedViewer } from './pinned-viewer-context'
import { PinnedViewerProvider } from './pinned-viewer-provider'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

vi.mock('@/hooks/use-desktop-viewport', () => ({ useDesktopViewport: vi.fn() }))
vi.mock('@/features/applications/viewer/display/viewer-activity-keepalive', () => ({
  ViewerActivityKeepalive: () => null
}))
vi.mock('@/shared/model/virtual-machines/use-virtual-machine-events', () => ({
  VirtualMachineEventsProvider: ({ children, enabled }: { children: React.ReactNode; enabled?: boolean }) => (
    <div data-events={String(enabled)}>{children}</div>
  )
}))
const mounts = vi.hoisted(() => ({ count: 0 }))
vi.mock('@/features/virtual-machines/console/vm-console', async () => {
  const react = await import('react')
  return {
    VmConsole: ({
      variant,
      onPin,
      onClosure
    }: {
      variant?: string
      onPin?: () => void
      onClosure?: (closure: string | null) => void
    }) => {
      react.useEffect(() => {
        mounts.count += 1
      }, [])
      return (
        <div data-testid='console'>
          <span>variant:{variant ?? 'inline'}</span>
          {onPin ? <button onClick={onPin}>Pin console</button> : null}
          <button onClick={() => onClosure?.('machine_stopped')}>Stop machine</button>
        </div>
      )
    }
  }
})

const detail = {
  host: { hostId: 'lab', name: 'Lab' },
  machine: { hostId: 'lab', uuid: 'u-1', name: 'build', displayName: null, state: 'running' },
  console: {}
} as unknown as VirtualMachineDetailRead
const abilities = { console: { control: true, clipboard: true } } as unknown as VirtualMachineAbilities

const VmPage = () => (
  <VmDockedConsole
    hostId='lab'
    uuid='u-1'
    initial={detail}
    abilities={abilities}
  />
)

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
  expect(screen.getByText('The console is in the mini-player')).toBeInTheDocument()

  view.rerender(layout('other'))
  expect(screen.getByTestId('console')).toBe(console)
  view.rerender(layout('vm'))
  fireEvent.click(screen.getByRole('button', { name: 'Restore viewer' }))
  expect(screen.queryByRole('region', { name: 'build mini-player' })).not.toBeInTheDocument()
  expect(screen.getByTestId('console')).toBe(console)
  expect(screen.getByText('variant:inline')).toBeInTheDocument()
  expect(mounts.count).toBe(1)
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

import { useImperativeHandle } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('ConsolePlayer with RDP', () => {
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
})

import { useImperativeHandle, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff, sendBff } from '@/lib/http/bff'
import { BusyMachinesProvider } from '@/shared/model/workflows/busy-machines'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { stubViewport } from '@/shared/testing/viewport'
import { consoleProtocolKey } from '@/shared/ui/console-player/console-preferences'
import { VmConsole } from './vm-console'
import type { BusyMachine } from '@/shared/contracts/busy-machine'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { ConsoleScreenProps } from '@/shared/ui/console-player/console-screen-props'
import type { SavedSignIn } from '@rebroid/core/contracts/saved-sign-ins'
import type { MachineRdpInfo } from '@rebroid/core/virtual-machines/console'

const guest = vi.hoisted(() => ({ props: null as unknown }))

vi.mock('@/server/orchestrator/virtual-machines/actions/machine-workflow-actions', () => ({
  stopMachineWorkflowAction: vi.fn()
}))
vi.mock('@/hooks/use-virtual-machine-action-runner', () => ({
  useVirtualMachineActionRunner: () => ({
    run: vi.fn(),
    setUpConsole: vi.fn(),
    pending: () => undefined,
    shutdownInFlight: () => false,
    shutdownExpired: () => false
  })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/shared/ui/screen-stage/screen-stage', () => ({
  ScreenStage: ({ children }: { children?: ReactNode }) => <div>{children}</div>
}))
vi.mock('@/shared/ui/console-player/console-screens', () => ({
  consoleScreens: {
    vnc: () => <div data-testid='vnc' />,
    rdp: function FakeRdpScreen(props: ConsoleScreenProps) {
      guest.props = props
      useImperativeHandle(props.handle, () => ({ focus: () => undefined, guestSize: () => null }))
      return <div data-testid='rdp' />
    }
  }
}))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const machineUrl = `/api/bff/virtual-machines/machines/${hostId}/${uuid}`
const rdpUrl = `${machineUrl}/console/rdp`

const rdpInfo = (overrides: Partial<MachineRdpInfo> = {}): MachineRdpInfo => ({
  state: 'available',
  addresses: ['192.0.2.10'],
  storedAddress: null,
  certificate: { state: 'pinned', pinned: 'aa'.repeat(32), offered: null },
  signInId: null,
  ...overrides
})

const detail = (state = 'running') =>
  ({
    host: { hostId, name: 'Lab', kind: 'agent', state: 'connected', available: true, stale: false, refreshedAt: null },
    machine: { hostId, uuid, name: 'build', state, stateReason: 'booted' },
    console: {
      vnc: { state: 'ready', reason: null, hasPassword: true },
      pointer: 'tablet',
      clipboard: { state: 'agent-connected', reason: null },
      keyboardLayout: 'us',
      automation: { automation: 'idle', viewerInput: 'allow' }
    }
  }) as unknown as VirtualMachineDetailRead

const admin = virtualMachineAbilities({}, true)

const savedAccount = { username: 'maek', password: 'saved test password', domain: undefined }

/** What the web app answers to a read of the guest's RDP. */
let info: MachineRdpInfo
let signIns: SavedSignIn[]
/** What the next mints answer, in order. An RDP session after that. */
let refusals: Error[]
let minted: number
let busy: BusyMachine[]

const renderConsole = (props: Partial<Parameters<typeof VmConsole>[0]> = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <VmConsole
      hostId={hostId}
      uuid={uuid}
      initial={detail()}
      abilities={admin}
      {...props}
    />,
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
          <BusyMachinesProvider>
            <TooltipProvider>{children}</TooltipProvider>
          </BusyMachinesProvider>
        </QueryClientProvider>
      )
    }
  )
}

beforeEach(() => {
  stubViewport('desktop')
  guest.props = null
  info = rdpInfo()
  refusals = []
  minted = 0
  busy = []
  window.localStorage.clear()
  window.sessionStorage.clear()
  signIns = []
  vi.mocked(getBff).mockImplementation(async url => {
    if (url === rdpUrl) return info
    if (url === '/api/bff/automations/busy-machines') return busy
    if (url === '/api/bff/saved-sign-ins') return { signIns }
    return `${machineUrl}/connections` === url ? { connections: [] } : undefined
  })
  vi.mocked(sendBff).mockImplementation(async (url, body) => {
    if (url === `${rdpUrl}/certificate`) {
      const { fingerprint } = body as { fingerprint: string }
      info = rdpInfo({ certificate: { state: 'pinned', pinned: fingerprint, offered: null } })
      return info.certificate
    }
    if (url === `${rdpUrl}/address`) {
      const { address } = body as { address: string | null }
      info = rdpInfo({ storedAddress: address })
      return { address }
    }
    if (url === `${rdpUrl}/sign-in`) {
      const { signInId } = body as { signInId: string | null }
      info = { ...info, signInId }
      return { signInId }
    }
    const { protocol = 'vnc', askSignIn = true } = body as { protocol?: string; askSignIn?: boolean }
    const refused = protocol === 'rdp' ? refusals.shift() : undefined
    if (refused) throw refused
    minted += 1
    return {
      protocol,
      url: `wss://rebroid.test/console/vm/sessions/${minted}`,
      capabilities: { control: true, clipboard: true },
      pointer: 'tablet',
      signIn: askSignIn || !info.signInId ? null : { ...savedAccount, domain: '' }
    }
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
})

describe('a guest without an address', () => {
  beforeEach(() => {
    info = rdpInfo({ state: 'no-address', addresses: [] })
    window.localStorage.setItem(consoleProtocolKey(hostId, uuid), 'rdp')
  })

  it('takes one from an administrator, and then goes on', async () => {
    renderConsole({ canSetGuestAddress: true })
    expect(await screen.findByText('The address of the guest is not known.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Enter address' }))
    const dialog = await screen.findByRole('dialog', { name: 'Address of the guest' })
    fireEvent.change(within(dialog).getByLabelText('IP address'), { target: { value: ' 192.0.2.20 ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('dialog', { name: 'Sign in to build' })).toBeInTheDocument()
    expect(sendBff).toHaveBeenCalledWith(`${rdpUrl}/address`, { address: '192.0.2.20' }, 'PATCH')
  })
})

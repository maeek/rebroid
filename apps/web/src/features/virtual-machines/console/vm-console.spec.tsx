import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { VmConsole } from './vm-console'
import type { VirtualMachineConsoleInfo, VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { ConsolePlayerProps } from '@/shared/ui/console-player/console-player'
import type { MachineRdpInfo } from '@rebroid/core/virtual-machines/console'

const toast = vi.hoisted(() => vi.fn())
const mocks = vi.hoisted(() => ({
  props: [] as unknown[],
  run: vi.fn(),
  setUpConsole: vi.fn(),
  shutdownInFlight: vi.fn(),
  shutdownExpired: vi.fn()
}))

vi.mock('@/server/orchestrator/virtual-machines/actions/machine-workflow-actions', () => ({
  stopMachineWorkflowAction: vi.fn()
}))
vi.mock('@/hooks/use-failure-text', () => ({
  useFailureText: () => ({ toast: (title: string, error: unknown) => toast({ title, error }) })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/hooks/use-virtual-machine-action-runner', () => ({
  useVirtualMachineActionRunner: () => ({
    run: mocks.run,
    setUpConsole: mocks.setUpConsole,
    pending: () => undefined,
    shutdownInFlight: mocks.shutdownInFlight,
    shutdownExpired: mocks.shutdownExpired
  })
}))
vi.mock('@/shared/ui/console-player/console-player', () => ({
  ConsolePlayer: (props: ConsolePlayerProps) => {
    mocks.props.push(props)
    return <div data-testid='player'>{props.children}</div>
  }
}))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'

const consoleInfo = (overrides: Partial<VirtualMachineConsoleInfo> = {}): VirtualMachineConsoleInfo => ({
  vnc: { state: 'ready', reason: null, hasPassword: true },
  pointer: 'tablet',
  clipboard: { state: 'agent-connected', reason: null },
  keyboardLayout: 'pl',
  automation: { automation: 'idle', viewerInput: 'allow' },
  ...overrides
})

const detail = (state: string, info = consoleInfo()): VirtualMachineDetailRead =>
  ({
    host: { hostId, name: 'Lab', kind: 'agent', state: 'connected', available: true, stale: false, refreshedAt: null },
    machine: { hostId, uuid, name: 'build', state, stateReason: 'booted' },
    console: info
  }) as unknown as VirtualMachineDetailRead

const noRemoteDesktop: MachineRdpInfo = {
  state: 'unsupported',
  addresses: [],
  storedAddress: null,
  certificate: { state: 'none', pinned: null, offered: null },
  signInId: null
}

const admin = virtualMachineAbilities({}, true)
const viewer = virtualMachineAbilities({ 'virtual-machines:view': true, 'virtual-machines:open-console': true }, false)

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
)

const renderConsole = (initial: VirtualMachineDetailRead, abilities = admin, extra = {}) => {
  render(
    <VmConsole
      hostId={hostId}
      uuid={uuid}
      initial={initial}
      abilities={abilities}
      {...extra}
    />,
    { wrapper }
  )
  return mocks.props.at(-1) as ConsolePlayerProps
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.props.length = 0
  mocks.run.mockResolvedValue({ ok: true })
  mocks.setUpConsole.mockResolvedValue({ ok: true })
  vi.mocked(getBff).mockImplementation(async url => (url.endsWith('/console/rdp') ? noRemoteDesktop : undefined))
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

describe('VmConsole', () => {
  it('offers Start only with the start permission', () => {
    expect(renderConsole(detail('shutoff'), viewer).blockActions?.stopped).toEqual([])
  })
})

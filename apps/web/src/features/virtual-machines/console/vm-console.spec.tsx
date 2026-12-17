import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { consoleAutomationQueryKey } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { VmConsole } from './vm-console'
import type { VirtualMachineConsoleInfo, VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { ConsolePlayerProps } from '@/shared/ui/console-player/console-player'

const mocks = vi.hoisted(() => ({
  props: [] as unknown[],
  run: vi.fn(),
  setUpConsole: vi.fn()
}))

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/features/virtual-machines/use-virtual-machine-action-runner', () => ({
  useVirtualMachineActionRunner: () => ({
    run: mocks.run,
    setUpConsole: mocks.setUpConsole,
    pending: () => undefined
  })
}))
vi.mock('@/shared/ui/console-player/console-player', () => ({
  ConsolePlayer: (props: ConsolePlayerProps) => {
    mocks.props.push(props)
    return <div data-testid='player' />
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
    host: { hostId, name: 'Lab', kind: 'ssh', state: 'connected', available: true, stale: false, refreshedAt: null },
    machine: { hostId, uuid, name: 'build', state, stateReason: 'booted' },
    console: info
  }) as unknown as VirtualMachineDetailRead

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
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

describe('VmConsole', () => {
  it('mints through the console route of its machine', async () => {
    vi.mocked(sendBff).mockResolvedValue({ url: 'wss://rebroid.test/console/vm/sessions/x' })
    const props = renderConsole(detail('running'))
    const controller = new AbortController()
    await props.createSession(controller.signal)
    expect(sendBff).toHaveBeenCalledWith(
      `/api/bff/virtual-machines/machines/${hostId}/${uuid}/console/sessions`,
      {},
      'POST',
      controller.signal
    )
  })

  it('passes the account capabilities, clipboard state and keyboard layout', () => {
    const props = renderConsole(detail('running'), viewer)
    expect(props.block).toBeNull()
    expect(props.machineRunning).toBe(true)
    expect(props.capabilities).toEqual({ control: false, clipboard: false })
    expect(props.clipboard).toEqual({ state: 'agent-connected', reason: null })
    expect(props.keyboardLayout).toBe('pl')
  })

  it.each(['shutoff', 'crashed', 'suspended'])('blocks a %s machine as stopped and offers Start', state => {
    const props = renderConsole(detail(state))
    expect(props.block).toBe('stopped')
    expect(props.machineRunning).toBe(false)
    const [start] = props.blockActions?.stopped ?? []
    start?.onClick?.()
    expect(mocks.run).toHaveBeenCalledWith({ hostId, uuid }, 'start')
  })

  it('offers Start only with the start permission', () => {
    expect(renderConsole(detail('shutoff'), viewer).blockActions?.stopped).toEqual([])
  })

  it('blocks a machine whose console needs setup, with the reason, and sets it up', async () => {
    const props = renderConsole(
      detail('running', consoleInfo({ vnc: { state: 'setup-required', reason: 'no-vnc', hasPassword: null } }))
    )
    expect(props.block).toBe('setup-required')
    expect(props.blockDetail).toBe('The machine has no VNC graphics.')
    props.blockActions?.['setup-required']?.[0]?.onClick?.()
    expect(mocks.setUpConsole).toHaveBeenCalledWith({ hostId, uuid })
  })

  it('offers console setup only with the configure permission', () => {
    const props = renderConsole(
      detail('running', consoleInfo({ vnc: { state: 'setup-required', reason: 'no-vnc', hasPassword: null } })),
      viewer
    )
    expect(props.blockActions?.['setup-required']).toEqual([])
  })

  it('blocks a machine that applies its setup at the next start and offers Reboot', () => {
    const props = renderConsole(
      detail('running', consoleInfo({ vnc: { state: 'restart-required', reason: null, hasPassword: null } }))
    )
    expect(props.block).toBe('restart-required')
    props.blockActions?.['restart-required']?.[0]?.onClick?.()
    expect(mocks.run).toHaveBeenCalledWith({ hostId, uuid }, 'reboot')
  })

  it('blocks an unreachable console without an action', () => {
    const props = renderConsole(
      detail('running', consoleInfo({ vnc: { state: 'unreachable', reason: 'outside-mounts', hasPassword: null } }))
    )
    expect(props.block).toBe('unreachable')
    expect(props.blockActions?.unreachable).toBeUndefined()
  })

  it('links to the host when the host refuses the channel, for the caller that has the link', () => {
    expect(
      renderConsole(detail('running'), admin, { hostHref: '/hosts/lab-1' }).blockActions?.['forwarding-refused']
    ).toEqual([{ label: 'Open host', href: '/hosts/lab-1' }])
    expect(renderConsole(detail('running')).blockActions?.['forwarding-refused']).toEqual([])
  })

  it('follows the live machine state in the cache', () => {
    client.setQueryData(virtualMachineListQueryKey, {
      hosts: [],
      machines: [{ hostId, uuid, name: 'build', state: 'shutoff' }]
    })
    expect(renderConsole(detail('running')).block).toBe('stopped')
  })

  it('takes the automation state from the stream, and from the console info before it', () => {
    expect(renderConsole(detail('running')).automation).toEqual({ active: false, viewerInput: 'allow' })
    mocks.props.length = 0
    client.setQueryData(consoleAutomationQueryKey, {
      [`${hostId}/${uuid}`]: { automation: 'active', viewerInput: 'block' }
    })
    expect(renderConsole(detail('running')).automation).toEqual({ active: true, viewerInput: 'block' })
  })

  it('passes the full page link to the player', () => {
    render(
      <VmConsole
        hostId={hostId}
        uuid={uuid}
        initial={detail('running')}
        abilities={admin}
        fullPageHref='/viewer/vm/lab-1/x'
      />,
      { wrapper }
    )
    expect((mocks.props.at(-1) as ConsolePlayerProps).fullPageHref).toBe('/viewer/vm/lab-1/x')
    expect(screen.getByTestId('player')).toBeInTheDocument()
  })
})

import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { stopMachineWorkflowAction } from '@/server/orchestrator/virtual-machines/actions/machine-workflow-actions'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { consoleAutomationQueryKey } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { pagePath } from '@/shared/navigation/path'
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
  it('says that a host on SSH has no video, and nothing on another one', () => {
    expect(renderConsole(detail('running')).pictureNote).toBeUndefined()
    const overSsh = detail('running')
    const props = renderConsole({ ...overSsh, host: { ...overSsh.host, kind: 'ssh' } })
    render(<>{props.pictureNote}</>)
    expect(screen.getByText(/connected over SSH, so its consoles have no video/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'About SSH hosts' })).toHaveAttribute(
      'href',
      expect.stringContaining('#add-a-host-over-ssh')
    )
  })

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

  describe('with a setup that waits for a shutdown and start', () => {
    const waiting = (state = 'running') =>
      detail(state, consoleInfo({ vnc: { state: 'restart-required', reason: null, hasPassword: null } }))
    const labels = (props: ConsolePlayerProps) => props.blockActions?.['restart-required']?.map(action => action.label)

    it('asks, then shuts the machine down', () => {
      const props = renderConsole(waiting())
      expect(props.block).toBe('restart-required')
      expect(labels(props)).toEqual(['Shut down'])
      act(() => props.blockActions?.['restart-required']?.[0]?.onClick?.())
      expect(mocks.run).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Shut down' }))
      expect(mocks.run).toHaveBeenCalledWith({ hostId, uuid }, 'shutdown')
    })

    it('waits for the shutdown, and offers Force off when it does not finish', () => {
      mocks.shutdownInFlight.mockReturnValue(true)
      expect(renderConsole(waiting()).blockActions?.['restart-required']).toMatchObject([{ pending: true }])
      mocks.shutdownInFlight.mockReturnValue(false)
      mocks.shutdownExpired.mockReturnValue(true)
      expect(labels(renderConsole(waiting()))).toEqual(['Shut down', 'Force off'])
      expect(labels(renderConsole(waiting('shutting-down')))).toEqual(['Force off'])
      expect(labels(renderConsole(waiting('shutting-down'), viewer))).toEqual([])
    })

    it('offers nothing without the permission to stop, or for a paused machine', () => {
      expect(labels(renderConsole(waiting(), viewer))).toEqual([])
      expect(labels(renderConsole(waiting('paused')))).toEqual([])
    })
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
    ).toEqual([{ label: 'Open agent', href: '/hosts/lab-1' }])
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

  it('passes the link to the workflow runs only when it has one', () => {
    expect(renderConsole(detail('running')).automationHref).toBeUndefined()
    const workflowsHref = pagePath('/machines/vm/[hostId]/[uuid]/workflows', { hostId, uuid })
    expect(renderConsole(detail('running'), admin, { workflowsHref }).automationHref).toBe(workflowsHref)
  })

  it('lets only an administrator stop the workflow of someone else', async () => {
    expect(renderConsole(detail('running')).onStopAutomation).toBeUndefined()
    vi.mocked(stopMachineWorkflowAction).mockResolvedValue({
      ok: true,
      data: { stopped: true },
      requestId: 'request-id'
    })
    await renderConsole(detail('running'), admin, { canStopWorkflow: true }).onStopAutomation?.()
    expect(stopMachineWorkflowAction).toHaveBeenCalledWith({ hostId, uuid })
  })

  it('says when the workflow could not be stopped, also when the web app does not answer', async () => {
    vi.mocked(stopMachineWorkflowAction).mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(
      renderConsole(detail('running'), admin, { canStopWorkflow: true }).onStopAutomation?.()
    ).resolves.toBeUndefined()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'The workflow was not stopped' }))
  })

  it('passes the full page link to the player', () => {
    render(
      <VmConsole
        hostId={hostId}
        uuid={uuid}
        initial={detail('running')}
        abilities={admin}
        fullPageHref={pagePath('/viewer/vm/[hostId]/[uuid]', { hostId: 'lab-1', uuid: 'x' })}
      />,
      { wrapper }
    )
    expect((mocks.props.at(-1) as ConsolePlayerProps).fullPageHref).toBe('/viewer/vm/lab-1/x')
    expect(screen.getByTestId('player')).toBeInTheDocument()
  })
})

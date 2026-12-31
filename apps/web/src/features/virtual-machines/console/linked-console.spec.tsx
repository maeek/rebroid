import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { stubViewport } from '@/shared/testing/viewport'
import { VmConsole } from './vm-console'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { ConsolePlayerProps } from '@/shared/ui/console-player/console-player'
import type { ConsoleClosure } from '@/shared/ui/console-player/console-session'
import type { RemoteScreenProps } from '@/shared/ui/remote-screen/remote-screen'
import type { MachineConnection, MachineConnections } from '@rebroid/core/virtual-machines/connections'
import type { MachineRdpInfo } from '@rebroid/core/virtual-machines/console'

type ScreenProps = RemoteScreenProps & { onClosure?: (closure: ConsoleClosure | null) => void }
const shown = vi.hoisted(() => ({ props: null as unknown }))
const remoteScreen = () => shown.props as ScreenProps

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
vi.mock('@/shared/ui/console-player/console-player', () => ({
  ConsolePlayer: ({ switcher }: ConsolePlayerProps) => <div data-testid='console'>{switcher}</div>
}))
vi.mock('@/shared/ui/remote-screen/remote-screen', () => ({
  RemoteScreen: (props: ScreenProps) => {
    shown.props = props
    return (
      <div data-testid='link'>
        {props.switcher}
        {props.prompt?.title}
        {props.prompt?.actions.map(action => (
          <button
            key={action.label}
            type='button'
            onClick={action.onClick}
          >
            {action.label}
          </button>
        ))}
        {props.children}
      </div>
    )
  }
}))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const listUrl = `/api/bff/virtual-machines/machines/${hostId}/${uuid}/connections`
const rdpUrl = `/api/bff/virtual-machines/machines/${hostId}/${uuid}/console/rdp`

const connection = (id: string, name: string, protocol: MachineConnection['protocol'] = 'ssh'): MachineConnection => ({
  id,
  name,
  protocol,
  host: null,
  port: 22,
  ...plainConnectionAccess,
  identity: { pinned: null, offered: null },
  createdAt: '2026-12-25T10:00:00.000Z'
})
const shell = connection('one', 'Shell')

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

const refusal = (code: string, status: number) =>
  new ActionResultError({
    message: 'Refused',
    messageKey: `errors.orchestrator.${code}` as never,
    code: 'conflict',
    status,
    requestId: 'req-1'
  })

let links: MachineConnection[]
let rdpState: MachineRdpInfo['state']
let readLinks: () => Promise<MachineConnections>

const access = { use: true, manage: true, typeAddress: true }

const renderConsole = (props: Partial<Parameters<typeof VmConsole>[0]> = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <VmConsole
      hostId={hostId}
      uuid={uuid}
      initial={detail()}
      abilities={virtualMachineAbilities({}, true)}
      connections={access}
      {...props}
    />,
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      )
    }
  )
}
const choose = async (name: string) => fireEvent.click(await screen.findByRole('tab', { name }))

beforeEach(() => {
  vi.resetAllMocks()
  stubViewport('desktop')
  shown.props = null
  links = [shell]
  rdpState = 'unsupported'
  readLinks = async () => ({ connections: links, typedAddresses: true, foundAddresses: 'available' })
  window.localStorage.clear()
  vi.mocked(getBff).mockImplementation(async url => {
    if (url === listUrl) return readLinks()
    if (url === rdpUrl) {
      return {
        state: rdpState,
        addresses: [],
        storedAddress: null,
        certificate: { state: 'none', pinned: null, offered: null },
        signInId: null
      } satisfies MachineRdpInfo
    }
    return undefined
  })
})

describe('opening a connection', () => {
  const open = async () => {
    renderConsole()
    await choose('Shell')
  }
  const target = { protocol: 'ssh', host: null, port: 22 }
  const mint = () => remoteScreen().createSession(new AbortController().signal, { askSignIn: false })

  it('asks before it connects beside a workflow, and again after a workflow closed it', async () => {
    vi.mocked(sendBff).mockRejectedValueOnce(refusal('rdp_workflow_active', 409))
    await open()
    act(() => void mint())
    const dialog = await screen.findByRole('dialog', { name: 'Connect while a workflow runs?' })
    expect(dialog).not.toHaveTextContent('Windows')
    expect(remoteScreen().prompt?.name).toBe('workflow')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(remoteScreen().prompt).toBeNull())

    vi.mocked(sendBff).mockResolvedValue({ url: 'wss://rebroid.test/console/vm/sessions/1' })
    await mint()
    expect(vi.mocked(sendBff).mock.lastCall?.[1]).toEqual({
      target,
      duringAutomation: true,
      askSignIn: false,
      filesOnly: false
    })
    act(() => remoteScreen().onClosure?.('workflow'))
    await mint()
    expect(vi.mocked(sendBff).mock.lastCall?.[1]).toEqual({
      target,
      duringAutomation: false,
      askSignIn: false,
      filesOnly: false
    })
  })

  it('uses a sign-in that was saved while connecting, and leaves everything else as it is now', async () => {
    await open()
    links = [{ ...shell, name: 'Renamed' }]
    vi.mocked(sendBff).mockResolvedValue({ ...links[0], signInId: 'mine' })
    await act(async () => void (await remoteScreen().chooseSignIn?.('mine', '')))
    expect(sendBff).toHaveBeenCalledExactlyOnceWith(
      `${listUrl}/one`,
      { ...target, ...plainConnectionAccess, name: 'Renamed', signInId: 'mine' },
      'PATCH'
    )
    await waitFor(() => expect(remoteScreen()).toMatchObject({ name: 'Renamed', signInId: 'mine' }))
  })

  it('connects to the address of the list once the server says that it changed', async () => {
    vi.mocked(sendBff).mockRejectedValueOnce(
      new ActionResultError({
        message: 'Changed',
        messageKey: 'errors.remoteDesktops.targetChanged',
        code: 'conflict',
        status: 409,
        requestId: 'req-1'
      })
    )
    await open()
    links = [{ ...shell, host: '192.0.2.7' }]
    await expect(mint()).rejects.toThrow('Changed')
    await waitFor(async () => {
      await mint()
      expect(vi.mocked(sendBff).mock.lastCall?.[1]).toMatchObject({ target: { ...target, host: '192.0.2.7' } })
    })
  })
})

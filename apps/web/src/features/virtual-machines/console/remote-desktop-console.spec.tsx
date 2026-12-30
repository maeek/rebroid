import { useImperativeHandle, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff, sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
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
const rdpScreen = () => guest.props as ConsoleScreenProps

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
const sessionsUrl = `${machineUrl}/console/sessions`
const rdpUrl = `${machineUrl}/console/rdp`
const typed = { username: 'Anna', password: 'correct horse battery', domain: 'LAB' }

const rdpInfo = (overrides: Partial<MachineRdpInfo> = {}): MachineRdpInfo => ({
  state: 'available',
  addresses: ['192.0.2.10'],
  storedAddress: null,
  certificate: { state: 'pinned', pinned: 'aa'.repeat(32), offered: null },
  signInId: null,
  ...overrides
})
const changed = rdpInfo({ certificate: { state: 'changed', pinned: 'aa'.repeat(32), offered: 'bb'.repeat(32) } })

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
const withoutClipboard = virtualMachineAbilities(
  {
    'virtual-machines:view': true,
    'virtual-machines:open-console': true,
    'virtual-machines:control-console': true
  },
  false
)

const savedSignIn: SavedSignIn = {
  id: '3b0c7c52-6d0b-4a0f-9a55-0c1f0d5f7a11',
  name: 'maek',
  username: 'maek',
  domain: '',
  secret: 'password',
  createdAt: '2026-12-17T10:01:00.000Z',
  updatedAt: '2026-12-17T10:01:00.000Z'
}
const savedAccount = { username: 'maek', password: 'saved test password', domain: undefined }

/** What the web app answers to a read of the guest's RDP. */
let info: MachineRdpInfo
let signIns: SavedSignIn[]
/** What the next mints answer, in order. An RDP session after that. */
let refusals: Error[]
let minted: number
let busy: BusyMachine[]

const refusal = (code: string) =>
  new ActionResultError({
    message: 'Refused',
    messageKey: `errors.orchestrator.${code}` as never,
    code: 'conflict',
    status: 409,
    requestId: 'req-1'
  })

const posts = (url: string) =>
  vi
    .mocked(sendBff)
    .mock.calls.filter(([target]) => target === url)
    .map(([, body]) => body)
const rdpMints = () => posts(sessionsUrl).filter(body => (body as { protocol?: string }).protocol === 'rdp')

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

const chooseRdp = async () => {
  fireEvent.click(await screen.findByRole('tab', { name: 'RDP' }))
}
const signIn = async () => {
  const dialog = await screen.findByRole('dialog', { name: 'Sign in to build' })
  fireEvent.change(within(dialog).getByLabelText('User name'), { target: { value: typed.username } })
  fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: typed.password } })
  fireEvent.change(within(dialog).getByLabelText('Domain'), { target: { value: typed.domain } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Connect' }))
}
const connect = async () => {
  await chooseRdp()
  await signIn()
  await screen.findByTestId('rdp')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  act(() => rdpScreen().onConnected())
}
const close = (reason: string) => act(() => rdpScreen().onClosed({ reason, focused: false, picture: null }))
const credentials = () => rdpScreen().remoteDesktop?.credentials()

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
afterEach(() => vi.unstubAllGlobals())

describe('the shared folder', () => {
  it('is announced to the guest', async () => {
    renderConsole({ sharedFolder: 'vm:lab-1/build' })
    await connect()
    expect(rdpScreen().remoteDesktop?.sharedFolder).toBe('vm:lab-1/build')
  })

  it('connects RDP when its section asks for it', async () => {
    info = rdpInfo({ signInId: savedSignIn.id })
    signIns = [savedSignIn]
    window.localStorage.setItem(consoleProtocolKey(hostId, uuid), 'rdp')
    const { rerender } = renderConsole({ remoteDesktopRequest: 0 })
    await screen.findByRole('tab', { name: 'RDP', selected: true })
    expect(rdpMints()).toHaveLength(0)
    rerender(
      <VmConsole
        hostId={hostId}
        uuid={uuid}
        initial={detail()}
        abilities={admin}
        remoteDesktopRequest={1}
      />
    )
    await screen.findByTestId('rdp')
    expect(rdpMints()).toHaveLength(1)
    expect(credentials()).toEqual(savedAccount)
  })
})

describe('the choice of RDP', () => {
  it('opens the console by default', async () => {
    renderConsole()
    expect(await screen.findByRole('tab', { name: 'RDP' })).toHaveAttribute('aria-selected', 'false')
    expect(await screen.findByTestId('vnc')).toBeInTheDocument()
    expect(posts(sessionsUrl)).toEqual([{}])
  })

  it.each(['unsupported', 'off'] as const)('is absent where the guest is %s', async state => {
    info = rdpInfo({ state })
    window.localStorage.setItem(consoleProtocolKey(hostId, uuid), 'rdp')
    renderConsole()
    expect(await screen.findByTestId('vnc')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(rdpMints()).toEqual([])
  })

  it('is absent, and not looked up, without the permission for the clipboard or while the machine is off', async () => {
    const view = renderConsole({ abilities: withoutClipboard })
    expect(await screen.findByTestId('vnc')).toBeInTheDocument()
    view.unmount()
    renderConsole({ initial: detail('shutoff') })
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(getBff).not.toHaveBeenCalledWith(rdpUrl, expect.anything())
  })

  it('is remembered for the machine, and then waits for the person to sign in', async () => {
    window.localStorage.setItem(consoleProtocolKey(hostId, uuid), 'rdp')
    renderConsole()
    expect(await screen.findByText('build is not connected.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(sendBff).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await signIn()
    expect(await screen.findByTestId('rdp')).toBeInTheDocument()
  })

  it('leads back to the console', async () => {
    window.localStorage.setItem(consoleProtocolKey(hostId, uuid), 'rdp')
    renderConsole()
    fireEvent.click(await screen.findByRole('button', { name: 'Open console' }))
    expect(await screen.findByTestId('vnc')).toBeInTheDocument()
    expect(window.localStorage.getItem(consoleProtocolKey(hostId, uuid))).toBe('vnc')
  })
})

describe('the sign-in to the guest', () => {
  it('goes to the screen alone: into no request, no storage and no element', async () => {
    renderConsole()
    await connect()
    expect(credentials()).toEqual(typed)
    expect(rdpMints()).toEqual([{ protocol: 'rdp', duringAutomation: false, askSignIn: true }])

    // Without its form, no field holds what was typed.
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
    const requests = JSON.stringify([vi.mocked(sendBff).mock.calls, vi.mocked(getBff).mock.calls])
    const stored = JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }, document.cookie])
    for (const secret of [typed.username, typed.password]) {
      for (const place of [requests, stored, document.documentElement.outerHTML, window.location.href])
        expect(place).not.toContain(secret)
    }
  })

  it('serves a reconnect, which takes a new session', async () => {
    renderConsole()
    await connect()
    const first = rdpScreen().url
    close('lost')
    await waitFor(() => expect(rdpMints()).toHaveLength(2), { timeout: 3000 })
    await waitFor(() => expect(rdpScreen().url).not.toBe(first))
    expect(credentials()).toEqual(typed)
  })

  it.each([
    ['sign_in_refused', 'The computer rejected the sign-in.'],
    ['sign_in_not_allowed', 'This account is not allowed to use Remote Desktop on the computer.']
  ])('is forgotten and asked for again after %s', async (reason, text) => {
    renderConsole()
    await connect()
    const asked = rdpScreen()
    close(reason)
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to build' })
    expect(within(dialog).getByText(text)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Password')).toHaveValue('')
    expect(asked.remoteDesktop?.credentials()).toBeNull()
    expect(rdpMints()).toHaveLength(1)
  })

  it.each(['guest_ended', 'protocol_error', 'idle'])('is asked for again by a reconnect after %s', async reason => {
    renderConsole()
    await connect()
    const asked = rdpScreen()
    close(reason)
    expect(asked.remoteDesktop?.credentials()).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect' }))
    expect(await screen.findByRole('dialog', { name: 'Sign in to build' })).toBeInTheDocument()
    expect(rdpMints()).toHaveLength(1)
  })

  it('is forgotten when the person disconnects', async () => {
    renderConsole()
    await connect()
    const asked = rdpScreen()
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(asked.remoteDesktop?.credentials()).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('is forgotten when the person changes to the console, or leaves the page', async () => {
    const view = renderConsole()
    await connect()
    const asked = rdpScreen()
    fireEvent.click(screen.getByRole('tab', { name: 'Console' }))
    expect(asked.remoteDesktop?.credentials()).toBeNull()
    view.unmount()

    window.localStorage.clear()
    renderConsole()
    await connect()
    fireEvent(window, new Event('pagehide'))
    expect(credentials()).toBeNull()
  })
})

describe('a workflow on the machine', () => {
  it('is asked about first, and the answer goes with the next session', async () => {
    refusals = [refusal('rdp_workflow_active')]
    renderConsole()
    await chooseRdp()
    await signIn()
    const dialog = await screen.findByRole('dialog', { name: 'Connect while a workflow runs?' })
    expect(rdpMints()).toEqual([{ protocol: 'rdp', duringAutomation: false, askSignIn: true }])
    expect(screen.queryByTestId('rdp')).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect' }))
    await screen.findByTestId('rdp')
    expect(rdpMints()[1]).toEqual({ protocol: 'rdp', duringAutomation: true, askSignIn: true })
    expect(credentials()).toEqual(typed)
  })

  it('is asked about before its first screen step, without a session that would lock the screen', async () => {
    busy = [{ targetKind: 'virtual-machine', targetDeviceId: uuid, targetHostId: hostId, run: null }]
    renderConsole()
    await chooseRdp()
    await signIn()
    const dialog = await screen.findByRole('dialog', { name: 'Connect while a workflow runs?' })
    expect(rdpMints()).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect' }))
    await screen.findByTestId('rdp')
    expect(rdpMints()).toEqual([{ protocol: 'rdp', duringAutomation: true, askSignIn: true }])
  })

  it('is asked about again once a workflow closed the session', async () => {
    refusals = [refusal('rdp_workflow_active')]
    renderConsole()
    await chooseRdp()
    await signIn()
    const dialog = await screen.findByRole('dialog', { name: 'Connect while a workflow runs?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect' }))
    await screen.findByTestId('rdp')
    act(() => rdpScreen().onConnected())
    close('workflow')
    expect(
      screen.getByText('The connection was closed because a workflow is using the virtual machine.')
    ).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect' }))
    await waitFor(() => expect(rdpMints()).toHaveLength(3))
    expect(rdpMints()[2]).toEqual({ protocol: 'rdp', duringAutomation: false, askSignIn: true })
  })

  it('that keeps people out says so and offers the console', async () => {
    refusals = [refusal('rdp_blocked_by_workflow')]
    renderConsole()
    await chooseRdp()
    await signIn()
    expect(await screen.findByText('build could not be opened.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open console' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Connect while a workflow runs?' })).not.toBeInTheDocument()
  })
})

describe('a certificate that changed', () => {
  const dialogName = { name: 'The certificate has changed' }
  /** The guest offered another certificate, so the orchestrator closed the session before anyone signed in. */
  const meetsAnother = async () => {
    await connect()
    info = changed
    close('identity_changed')
  }

  it('shows both fingerprints, and connects with the same sign-in once the person trusts the new one', async () => {
    renderConsole()
    await meetsAnother()
    const dialog = await screen.findByRole('dialog', dialogName)
    expect(within(dialog).getByText(Array(32).fill('AA').join(':'))).toBeInTheDocument()
    expect(within(dialog).getByText(Array(32).fill('BB').join(':'))).toBeInTheDocument()
    expect(rdpMints()).toHaveLength(1)
    expect(posts(`${rdpUrl}/certificate`)).toEqual([])

    fireEvent.click(within(dialog).getByRole('button', { name: 'Trust and connect' }))
    await waitFor(() => expect(rdpMints()).toHaveLength(2))
    await screen.findByTestId('rdp')
    expect(posts(`${rdpUrl}/certificate`)).toEqual([{ fingerprint: 'bb'.repeat(32) }])
    expect(credentials()).toEqual(typed)
  })

  it('stays untrusted when the person closes the question', async () => {
    renderConsole()
    await meetsAnother()
    const dialog = await screen.findByRole('dialog', dialogName)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('button', { name: 'Compare fingerprints' })).toBeInTheDocument()
    expect(posts(`${rdpUrl}/certificate`)).toEqual([])
    expect(rdpMints()).toHaveLength(1)
  })

  it('keeps the question open when the trust could not be saved', async () => {
    renderConsole()
    await meetsAnother()
    vi.mocked(sendBff).mockRejectedValueOnce(new Error('The server returned an invalid response.'))
    fireEvent.click(await screen.findByRole('button', { name: 'Trust and connect' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Trust and connect' })).toBeEnabled())
    expect(screen.getByRole('dialog', dialogName)).toBeInTheDocument()
    expect(rdpMints()).toHaveLength(1)
  })
})

describe('a saved sign-in', () => {
  const abilities = { use: true, manage: false, typeAddress: false }
  const choices = () => posts(`${rdpUrl}/sign-in`)
  const open = async () => {
    await chooseRdp()
    return screen.findByRole('dialog', { name: 'Sign in to build' })
  }

  beforeEach(() => {
    signIns = [savedSignIn]
  })

  it('is offered in the form, and used from then on', async () => {
    renderConsole({ connections: abilities })
    const dialog = await open()
    expect(await within(dialog).findByRole('combobox', { name: 'Sign-in' })).toHaveTextContent('maek')
    expect(within(dialog).queryByLabelText('Password')).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect' }))
    await screen.findByTestId('rdp')
    expect(choices()).toEqual([{ address: null, signInId: savedSignIn.id }])
    expect(rdpMints()).toEqual([{ protocol: 'rdp', duringAutomation: false, askSignIn: false }])
    expect(credentials()).toEqual(savedAccount)
  })

  it('that is in use connects without a question', async () => {
    info = rdpInfo({ signInId: savedSignIn.id })
    renderConsole({ connections: abilities })
    await chooseRdp()
    await screen.findByTestId('rdp')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(credentials()).toEqual(savedAccount)
  })

  it('that the computer rejects is asked for again, without the saved one', async () => {
    info = rdpInfo({ signInId: savedSignIn.id })
    renderConsole({ connections: abilities })
    await chooseRdp()
    await screen.findByTestId('rdp')
    close('sign_in_refused')
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to build' })
    expect(within(dialog).getByText('The computer rejected the sign-in.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Password')).toHaveValue('')
    await signIn()
    await waitFor(() => expect(rdpMints()).toHaveLength(2))
    expect(rdpMints()[1]).toMatchObject({ askSignIn: true })
    await screen.findByTestId('rdp')
    expect(credentials()).toEqual(typed)
  })

  it('can be forgotten, and is not used any more then', async () => {
    info = rdpInfo({ signInId: savedSignIn.id })
    renderConsole({ connections: abilities })
    await chooseRdp()
    await screen.findByTestId('rdp')
    act(() => rdpScreen().onConnected())
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Use another sign-in' }))
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to build' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Forget sign-in' }))
    await waitFor(() => expect(choices()).toEqual([{ address: null, signInId: null }]))
    await waitFor(() =>
      expect(within(dialog).queryByRole('button', { name: 'Forget sign-in' })).not.toBeInTheDocument()
    )
    expect(rdpMints()).toHaveLength(1)
  })

  it('stays in use when the person closes the form for another one', async () => {
    info = rdpInfo({ signInId: savedSignIn.id })
    renderConsole({ connections: abilities })
    await chooseRdp()
    await screen.findByTestId('rdp')
    act(() => rdpScreen().onConnected())
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Use another sign-in' }))
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to build' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(rdpMints()).toHaveLength(2))
    expect(choices()).toEqual([])
  })

  it('is not offered while remote desktops are off', async () => {
    renderConsole()
    const dialog = await open()
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('switch')).not.toBeInTheDocument()
    expect(getBff).not.toHaveBeenCalledWith('/api/bff/saved-sign-ins', expect.anything())
  })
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

  it('says so to everyone else, without a form', async () => {
    renderConsole()
    expect(await screen.findByText('The address of the guest is not known.')).toBeInTheDocument()
    expect(screen.getByText('The host reports no IP address for this virtual machine.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enter address' })).not.toBeInTheDocument()
    info = rdpInfo()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Connect' })).toBeInTheDocument()
  })
})

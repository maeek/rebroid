import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  enrolHostAction,
  removeHostAction,
  updateHostAction
} from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { agentHost, connectedState, hostEnrolment, localHost } from './host-fixtures'
import { HostPageClient, type HostView } from './host-page-client'
import type { HostInventory } from './host-inventory-summary'
import type { DockerEngine } from '@/shared/contracts/platform'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const replace = vi.fn()
const refresh = vi.fn()
vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace, refresh })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/host-actions', () => ({
  acceptHostKeyAction: vi.fn(),
  enrolHostAction: vi.fn(),
  reconnectHostAction: vi.fn(),
  rekeyHostAction: vi.fn(),
  removeHostAction: vi.fn(),
  updateHostAction: vi.fn()
}))

let served: VirtualMachineHost[] = []
const resources = {
  collectedAt: '2026-12-18T10:00:00.000Z',
  cpuCount: 4,
  cpu: { userNs: 100, kernelNs: 0, idleNs: 900, iowaitNs: 0 },
  memory: { totalKib: 1000, freeKib: 400, buffersKib: 100, cachedKib: 200 }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBff).mockImplementation((url: string) => {
    if (url.endsWith('/hosts')) return Promise.resolve(served)
    if (url.endsWith('/resources')) return Promise.resolve(resources)
    if (url.includes('/metrics?')) return new Promise(() => undefined)
    return Promise.resolve({ hosts: [], machines: [] })
  })
})

const renderHost = (
  host: VirtualMachineHost,
  featureEnabled = true,
  view: HostView = 'settings',
  inventory: Omit<HostInventory, 'machines'> = { networks: null, pools: null },
  dockerEnabled = true
) => {
  served = [localHost, host]
  return render(
    <HostPageClient
      hostId={host.id}
      initialHosts={served}
      featureEnabled={featureEnabled}
      dockerEnabled={dockerEnabled}
      view={view}
      inventory={{ value: inventory }}
    />,
    { wrapper: QueryClientWrapper }
  )
}

const renderOverview = (host: VirtualMachineHost, featureEnabled = true) => renderHost(host, featureEnabled, 'overview')

const sections = () => screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)

describe('the heading of an agent', () => {
  it('renames the agent in place, and has the lists read its name again', async () => {
    const lab = agentHost('lab-1', connectedState)
    vi.mocked(updateHostAction).mockResolvedValue(actionOk({ ...lab, name: 'Attic' }))
    renderOverview(lab)
    fireEvent.click(within(screen.getByRole('heading', { level: 1 })).getByRole('button', { name: lab.name }))
    const field = screen.getByRole('textbox', { name: 'Name' })
    fireEvent.change(field, { target: { value: ' Attic ' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(updateHostAction).toHaveBeenCalledWith({ hostId: lab.id, name: 'Attic' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('saves another color from the settings', async () => {
    const lab = agentHost('lab-1', connectedState)
    vi.mocked(updateHostAction).mockResolvedValue(actionOk({ ...lab, color: 'pink' }))
    renderHost(lab)
    expect(screen.queryByRole('radio', { name: /automatic/i })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Pink' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Save/ }))
    await waitFor(() => expect(updateHostAction).toHaveBeenCalledWith({ hostId: lab.id, color: 'pink' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('offers the actions of its row, and none for the local host', async () => {
    renderOverview(agentHost('lab-1', connectedState))
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    const items = (await screen.findAllByRole('menuitem')).map(item => item.textContent)
    expect(items).toEqual(['Disable', 'New enrolment command', 'Remove agent'])
  })
})

describe('a connected host with an agent', () => {
  it('splits the host into Overview and Settings tabs', () => {
    renderOverview(agentHost('lab-1', connectedState, { name: 'Lab 1' }))
    expect(sections()).toEqual(['Resources', 'Overview', 'On this agent'])
    const overview = screen.getByRole('region', { name: 'Overview' })
    expect(overview).toHaveTextContent('9.0.0')
    expect(overview).toHaveTextContent('7.2.0')
    expect(overview).toHaveTextContent('Agent version0.9.0')
    expect(overview).toHaveTextContent('Agent address192.0.2.10')
    expect(overview).not.toHaveTextContent('Connected')
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByText('Agent')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/admin/hosts/lab-1/settings')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the connection, the agent and the danger zone on Settings', () => {
    renderHost(agentHost('lab-1', connectedState, { name: 'Lab 1' }))
    expect(sections()).toEqual(['Connection', 'Features', 'Agent', 'Danger zone'])
  })

  it('counts the machines, networks and pools and links to their filtered lists', () => {
    renderHost(agentHost('lab-1', connectedState, { name: 'Lab 1' }), true, 'overview', {
      networks: {
        host: {
          hostId: 'lab-1',
          name: 'Lab 1',
          kind: 'agent',
          state: 'connected',
          available: true,
          stale: false,
          refreshedAt: null
        },
        networks: [
          {
            hostId: 'lab-1',
            uuid: 'n1',
            name: 'default',
            state: 'active',
            autostart: true,
            forward: 'nat',
            bridge: 'virbr0',
            ipRanges: []
          },
          {
            hostId: 'lab-1',
            uuid: 'n2',
            name: 'lab',
            state: 'inactive',
            autostart: true,
            forward: null,
            bridge: null,
            ipRanges: []
          }
        ]
      },
      pools: null
    })
    expect(screen.getByRole('heading', { name: 'On this agent' })).toBeInTheDocument()
    const links = screen.getAllByRole('link', { name: 'Open list' }).map(link => link.getAttribute('href'))
    expect(links).toEqual([
      '/admin/virtual-machines/machines?host=lab-1',
      '/admin/virtual-machines/networks?host=lab-1',
      '/admin/virtual-machines/storage-pools?host=lab-1'
    ])
    expect(screen.getByText('1 running')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Needs attention' })).toBeInTheDocument()
    expect(screen.getByText('Stopped with autostart on')).toBeInTheDocument()
  })

  it('drops the summary while the feature is off', () => {
    renderOverview(agentHost('lab-1', connectedState), false)
    expect(screen.queryByRole('heading', { name: 'On this agent' })).toBeNull()
  })

  it('saves like a settings page: a bar appears with the first change and saves or discards it', async () => {
    const lab = agentHost('lab-1', connectedState, { name: 'Lab 1' })
    vi.mocked(updateHostAction).mockImplementation(() => {
      served = [localHost, { ...lab, name: 'Lab one', enabled: false }]
      return Promise.resolve(actionOk(served[1]))
    })
    renderHost(lab)
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Lab one' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Enabled' }))
    const bar = screen.getByRole('region', { name: 'Unsaved changes' })
    expect(bar).toHaveTextContent('2 unsaved changes')

    fireEvent.click(within(bar).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(updateHostAction).toHaveBeenCalled())
    expect(updateHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', name: 'Lab one', enabled: false })
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Lab one'))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull())
  })

  it('discards the edits and returns to the saved values', () => {
    renderHost(agentHost('lab-1', connectedState, { name: 'Lab 1' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Other' } })
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Unsaved changes' })).getByRole('button', { name: 'Discard' })
    )
    expect(screen.getByLabelText('Name')).toHaveValue('Lab 1')
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull()
  })

  it('keeps the edits and shows the field error when the orchestrator refuses a field', async () => {
    vi.mocked(updateHostAction).mockResolvedValue(
      actionError({
        message: 'Invalid',
        code: 'validation',
        fieldErrors: { name: ['This name is taken.'] }
      })
    )
    renderHost(agentHost('lab-1', connectedState, { name: 'Lab 1' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'bad' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('This name is taken.')).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('bad')
  })
})

describe('host states', () => {
  const problem = (state: VirtualMachineHost['state']) => {
    renderOverview(agentHost('lab-2', state, { name: 'Lab 2' }))
    return screen.getByRole(state.state === 'unreachable' ? 'alert' : 'status')
  }

  it('explains an unreachable host with its reason and reads nothing from it', () => {
    const notice = problem({
      state: 'unreachable',
      since: '2026-12-17T10:00:00Z',
      reason: { code: 'agent-disconnected', message: 'x' }
    })
    expect(notice).toHaveTextContent('Rebroid cannot reach Lab 2')
    expect(notice).toHaveTextContent('The agent on the host is not connected.')
    expect(screen.queryByRole('heading', { name: 'Live resources' })).toBeNull()
    expect(getBff).not.toHaveBeenCalledWith(expect.stringContaining('/resources'), expect.anything())
  })

  it('says a new host is waiting for its agent', () => {
    expect(problem({ state: 'not-enrolled' })).toHaveTextContent('Lab 2 is waiting for its agent')
    expect(screen.getByText('Waiting for agent')).toBeInTheDocument()
  })

  it('shows a host as connecting', () => {
    expect(problem({ state: 'connecting' })).toHaveTextContent('Connecting to Lab 2')
  })

  it('names an agent of another version', () => {
    expect(problem({ state: 'unsupported', reason: { code: 'agent-incompatible', message: 'x' } })).toHaveTextContent(
      "The agent's version does not work with this version of Rebroid."
    )
  })

  it('shows a reason it does not know as it came', () => {
    expect(problem({ state: 'unsupported', reason: { code: 'new', message: 'Something new.' } })).toHaveTextContent(
      'Something new.'
    )
  })

  it('shows only that a disabled host is turned off, and enables it there', async () => {
    const off = problem({ state: 'disabled' })
    expect(off).toHaveTextContent('Lab 2 is turned off')
    expect(screen.getByText('Disabled')).toBeInTheDocument()
    expect(sections()).toEqual(['Lab 2 is turned off'])

    vi.mocked(updateHostAction).mockImplementation(() => {
      served = [localHost, agentHost('lab-2', { state: 'connecting' }, { name: 'Lab 2' })]
      return Promise.resolve(actionOk(served[1]))
    })
    fireEvent.click(within(off).getByRole('button', { name: 'Enable' }))
    expect(await screen.findByText('Connecting to Lab 2')).toBeInTheDocument()
    expect(updateHostAction).toHaveBeenCalledWith({ hostId: 'lab-2', enabled: true })
    expect(screen.queryByRole('button', { name: 'Enable' })).toBeNull()
  })

  it('keeps a disabled host off when it could not be enabled', async () => {
    vi.mocked(updateHostAction).mockResolvedValue(actionError({ message: 'No', code: 'conflict' }))
    const off = problem({ state: 'disabled' })
    fireEvent.click(within(off).getByRole('button', { name: 'Enable' }))
    await waitFor(() => expect(updateHostAction).toHaveBeenCalled())
    await waitFor(() => expect(within(off).getByRole('button', { name: 'Enable' })).toBeEnabled())
    expect(off).toHaveTextContent('Lab 2 is turned off')
  })

  it('has no empty overview for a host it knows nothing about yet', () => {
    problem({ state: 'not-enrolled' })
    expect(screen.queryByRole('heading', { name: 'Overview' })).toBeNull()
  })

  it('reads the page again once the host connects', async () => {
    const waiting = agentHost('lab-2', { state: 'connecting' })
    renderOverview(waiting)
    served = [localHost, agentHost('lab-2', connectedState)]
    await waitFor(() => expect(refresh).toHaveBeenCalled(), { timeout: 5000 })
  })
})

describe('the agent section', () => {
  const lab = agentHost('lab-1', connectedState, { name: 'Lab 1' })
  const commandField = 'Run this on the host'
  const section = () => screen.getByRole('region', { name: 'Agent' })
  const enterAddress = () =>
    fireEvent.change(within(section()).getByRole('textbox', { name: 'Rebroid address' }), {
      target: { value: 'rebroid.example.com' }
    })
  const renew = () => fireEvent.click(within(section()).getByRole('button', { name: 'New enrolment command' }))

  it('asks before making a new command for a host that has an agent, and shows it on this page only', async () => {
    vi.mocked(enrolHostAction).mockImplementation(() => {
      served = [localHost, { ...lab, openEnrolment: { refusal: null } }]
      return Promise.resolve(actionOk(hostEnrolment()))
    })
    const view = renderHost(lab)
    enterAddress()
    renew()
    const dialog = await screen.findByRole('dialog', { name: 'Create a new command for Lab 1?' })
    expect(dialog).toHaveTextContent(
      'The existing agent remains active until you run the new enrolment command on the host.'
    )
    expect(enrolHostAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'New enrolment command' }))
    await waitFor(() =>
      expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', address: 'rebroid.example.com', docker: false })
    )
    expect(await within(section()).findByLabelText(commandField)).toHaveProperty('textContent', hostEnrolment().command)
    expect(section()).toHaveTextContent('First remove the agent that runs on the host: docker rm -f rebroid-host-agent')
    // The agent that is connected now is the old one, also after its connection was lost and came back.
    expect(section()).toHaveTextContent('Waiting for the agent to connect.')
    served = [
      localHost,
      { ...lab, openEnrolment: { refusal: null }, state: { ...connectedState, since: '2026-12-17T11:00:00Z' } }
    ]
    const reads = () => vi.mocked(getBff).mock.calls.filter(([url]) => String(url).endsWith('/hosts')).length
    const before = reads()
    await waitFor(() => expect(reads()).toBeGreaterThan(before), { timeout: 5000 })
    expect(section()).toHaveTextContent('Waiting for the agent to connect.')

    served = [
      localHost,
      {
        ...lab,
        openEnrolment: { refusal: { reason: 'incompatible', at: '2026-12-17T11:05:00Z', address: '192.0.2.11' } }
      }
    ]
    expect(
      await within(section()).findByText(
        'The agent from 192.0.2.11 was refused. Its version does not work with this version of Rebroid.',
        undefined,
        { timeout: 5000 }
      )
    ).toBeInTheDocument()

    view.unmount()
    renderHost(lab)
    expect(screen.queryByLabelText(commandField)).toBeNull()
  }, 20_000)

  it('makes a command at once for a host that has no agent yet', async () => {
    vi.mocked(enrolHostAction).mockResolvedValue(actionOk(hostEnrolment()))
    renderHost(agentHost('lab-1', { state: 'not-enrolled' }))
    enterAddress()
    renew()
    expect(await screen.findByLabelText(commandField)).toBeInTheDocument()
    expect(section()).not.toHaveTextContent('First remove the agent')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('says once when the replacing agent is connected, and takes the command away', async () => {
    vi.mocked(enrolHostAction).mockImplementation(() => {
      served = [localHost, agentHost('lab-1', { ...connectedState, since: '2026-12-17T11:00:00Z' }, { name: 'Lab 1' })]
      return Promise.resolve(actionOk(hostEnrolment()))
    })
    renderHost(lab)
    enterAddress()
    renew()
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'New enrolment command' }))
    await waitFor(
      () =>
        expect(toast).toHaveBeenCalledExactlyOnceWith({
          title: 'kvm1 is connected from 192.0.2.10.',
          variant: 'success'
        }),
      { timeout: 5000 }
    )
    expect(screen.queryByLabelText(commandField)).toBeNull()
  })

  describe('and Docker', () => {
    const box = () => within(section()).queryByRole('checkbox', { name: 'Docker in the command' })
    const waiting = agentHost('lab-1', { state: 'not-enrolled' })
    const withDocker = { ...lab, agent: { ...lab.agent!, services: ['libvirt', 'engine'] } }

    beforeEach(() => {
      vi.mocked(enrolHostAction).mockResolvedValue(actionOk(hostEnrolment()))
    })

    it('asks for it when it is chosen', async () => {
      renderHost(waiting)
      expect(box()).not.toBeChecked()
      fireEvent.click(box()!)
      enterAddress()
      renew()
      await waitFor(() =>
        expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', address: 'rebroid.example.com', docker: true })
      )
    })

    it('keeps it for a host whose agent serves it, also once that agent is gone', async () => {
      vi.mocked(enrolHostAction).mockImplementation(() => {
        served = [localHost, agentHost('lab-1', { state: 'unreachable' }, { openEnrolment: { refusal: null } })]
        return Promise.resolve(actionOk(hostEnrolment()))
      })
      renderHost(withDocker)
      expect(box()).toBeChecked()
      enterAddress()
      renew()
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'New enrolment command' }))
      await waitFor(() =>
        expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', address: 'rebroid.example.com', docker: true })
      )
      expect(await screen.findByText('Unreachable')).toBeInTheDocument()
      expect(box()).toBeChecked()
    })

    it('is all there is for a host without virtual machines', async () => {
      renderHost({ ...waiting, virtualMachines: false })
      expect(box()).toBeNull()
      enterAddress()
      renew()
      await waitFor(() =>
        expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', address: 'rebroid.example.com', docker: true })
      )
    })

    it('says that virtual machines turned on later need a new command', () => {
      renderHost({ ...withDocker, virtualMachines: false })
      const features = screen.getByRole('region', { name: 'Features' })
      expect(features).not.toHaveTextContent('new enrolment command')
      fireEvent.click(within(features).getByRole('switch', { name: 'Virtual machines' }))
      expect(features).toHaveTextContent('If you added this agent for Docker alone')
    })

    it('is not offered while Docker is off', async () => {
      renderHost({ ...withDocker, state: waiting.state }, true, 'settings', undefined, false)
      expect(box()).toBeNull()
      enterAddress()
      renew()
      await waitFor(() =>
        expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', address: 'rebroid.example.com', docker: false })
      )
    })
  })

  it('names the address of an agent that was refused', () => {
    renderHost({
      ...lab,
      agent: {
        version: '0.9.0',
        address: '192.0.2.10',
        duplicate: { at: '2026-12-17T10:12:00Z', address: '192.0.2.40' }
      }
    })
    // At the top of the page, above every section.
    expect(section()).not.toHaveTextContent('Another agent')
    expect(screen.getAllByRole('status').map(status => status.textContent)).toContainEqual(
      expect.stringMatching(
        /Another agent with the identity of this host was refused\. Last attempt: .+, from 192\.0\.2\.40\./
      )
    )
  })

  it('shows a refused address under its field', async () => {
    vi.mocked(enrolHostAction).mockResolvedValue(
      actionError({ message: 'Invalid', code: 'validation', fieldErrors: { address: ['Enter a host name.'] } })
    )
    renderHost(agentHost('lab-1', { state: 'not-enrolled' }))
    enterAddress()
    renew()
    expect(await within(section()).findByText('Enter a host name.')).toBeInTheDocument()
  })
})

describe('the local host', () => {
  it('can be renamed on Settings, and nothing else', async () => {
    vi.mocked(updateHostAction).mockImplementation(() => {
      served = [{ ...localHost, name: 'Basement' }]
      return Promise.resolve(actionOk(served[0]))
    })
    renderHost(localHost)
    expect(sections()).toEqual(['General'])
    expect(screen.getByText(/turned on and off in your deployment configuration/)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove agent' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'New enrolment command' })).toBeNull()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Basement ' } })
    const bar = screen.getByRole('region', { name: 'Unsaved changes' })
    fireEvent.click(within(bar).getByRole('button', { name: /^Save/ }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Basement' })).toBeInTheDocument()
    expect(updateHostAction).toHaveBeenCalledWith({ hostId: 'local', name: 'Basement' })
  })

  it('shows live resources only while the host is connected', async () => {
    renderOverview(agentHost('lab-1', connectedState, { name: 'Lab 1' }))
    expect(getBff).toHaveBeenCalledWith('/api/bff/platform/hosts/lab-1/metrics?range=1h', expect.anything())
    fireEvent.click(screen.getByRole('radio', { name: 'Live' }))
    expect(await screen.findByText('CPU')).toBeInTheDocument()
    expect(screen.getByText('Memory')).toBeInTheDocument()
    expect(screen.getByText('Live · every 5 s')).toBeInTheDocument()
    expect(getBff).toHaveBeenCalledWith('/api/bff/virtual-machines/hosts/lab-1/resources', expect.anything())
  })

  it('has the same tabs as other hosts', () => {
    renderOverview(localHost)
    expect(sections()).toEqual(['Resources', 'Overview', 'On this agent'])
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/admin/hosts/local/settings')
  })
})

describe('removing a host', () => {
  const lab = agentHost('lab-1', connectedState, { name: 'Lab 1' })

  const typeName = (dialog: HTMLElement, name: string) =>
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: name } })

  it('needs the host name typed, then removes and returns to the list', async () => {
    vi.mocked(removeHostAction).mockResolvedValue(actionOk(undefined))
    renderHost(lab)
    fireEvent.click(screen.getByRole('button', { name: 'Remove agent' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove Lab 1?' })
    expect(dialog).toHaveTextContent('Machines and apps that use this agent become unusable')
    const confirm = within(dialog).getByRole('button', { name: 'Remove' })
    expect(confirm).toBeDisabled()
    typeName(dialog, 'Lab')
    expect(confirm).toBeDisabled()
    typeName(dialog, 'Lab 1')
    expect(removeHostAction).not.toHaveBeenCalled()
    fireEvent.click(confirm)
    await waitFor(() => expect(removeHostAction).toHaveBeenCalledWith('lab-1'))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/hosts'))
  })

  it('lists the machines that become unusable', async () => {
    vi.mocked(getBff).mockImplementation((url: string) => {
      if (url.endsWith('/hosts')) return Promise.resolve(served)
      return Promise.resolve({
        hosts: [{ hostId: 'lab-1', name: 'Lab 1', kind: 'agent', state: 'connected', available: true, stale: false }],
        machines: [
          { hostId: 'lab-1', uuid: 'u1', name: 'web', displayName: 'Web front' },
          { hostId: 'lab-1', uuid: 'u2', name: 'db', displayName: null },
          { hostId: 'other', uuid: 'u3', name: 'elsewhere', displayName: null }
        ]
      })
    })
    renderHost(lab)
    await waitFor(() => expect(getBff).toHaveBeenCalledWith(expect.stringContaining('/machines'), expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: 'Remove agent' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('2 machines become unusable')).toBeInTheDocument()
    expect(within(dialog).getByText('Web front')).toBeInTheDocument()
    expect(within(dialog).getByText('db')).toBeInTheDocument()
    expect(within(dialog).queryByText('elsewhere')).toBeNull()
  })

  it('stays on the page with the failure when removal is refused', async () => {
    vi.mocked(removeHostAction).mockResolvedValue(actionError({ message: 'The host is busy.', code: 'conflict' }))
    renderHost(lab)
    fireEvent.click(screen.getByRole('button', { name: 'Remove agent' }))
    const dialog = await screen.findByRole('dialog')
    typeName(dialog, 'Lab 1')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await within(dialog).findByText('The host is busy.')
    expect(replace).not.toHaveBeenCalled()
  })

  it('does nothing when the confirmation is cancelled', async () => {
    renderHost(lab)
    fireEvent.click(screen.getByRole('button', { name: 'Remove agent' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(removeHostAction).not.toHaveBeenCalled()
  })
})

describe('in Polish', () => {
  it('translates the sections', () => {
    served = [localHost, agentHost('lab-1', connectedState)]
    renderWithLocale(
      <HostPageClient
        hostId='lab-1'
        initialHosts={served}
        featureEnabled
        dockerEnabled
        view='settings'
      />,
      'pl',
      { wrapper: QueryClientWrapper }
    )
    expect(sections()).toEqual(['Połączenie', 'Funkcje', 'Agent', 'Strefa zagrożenia'])
    expect(screen.getByRole('link', { name: 'Przegląd' })).toBeInTheDocument()
  })
})

describe('a host while only Docker is on', () => {
  const lab = agentHost(
    'lab-1',
    { state: 'connected' },
    {
      name: 'Lab 1',
      agent: { version: '0.9.0', address: '192.0.2.10', duplicate: null, services: ['libvirt', 'engine'] }
    }
  )

  it('leads to its containers and leaves out what only libvirt knows', () => {
    renderOverview(lab, false)
    // Rebroid measures the host itself, so what it used needs no libvirt. The live graph does.
    expect(sections()).toEqual(['Resources', 'Overview'])
    expect(screen.queryByRole('radio', { name: 'Live' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Docker' })).toHaveAttribute('href', '/admin/docker/containers?host=lab-1')
    expect(screen.queryByRole('link', { name: 'Virtual machines' })).toBeNull()
  })

  it('makes a new command with Docker, without asking', async () => {
    vi.mocked(enrolHostAction).mockResolvedValue(actionOk(hostEnrolment()))
    renderHost(lab, false)
    expect(screen.queryByRole('checkbox', { name: /Docker/ })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Rebroid address' }), {
      target: { value: 'rebroid.example.com' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'New enrolment command' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'New enrolment command' }))
    await waitFor(() =>
      expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', address: 'rebroid.example.com', docker: true })
    )
  })
})

describe('Docker of an agent', () => {
  const engine: DockerEngine = {
    hostname: 'attic',
    serverVersion: '29.1.0',
    operatingSystem: 'Debian 13',
    architecture: 'x86_64',
    kernelVersion: '6.12.0',
    cpus: 8,
    memoryBytes: 16 * 1024 ** 3,
    dataRoot: '/var/lib/docker',
    storageDriver: 'overlay2',
    details: {
      containers: { total: 24, running: 20, paused: 1, stopped: 3 },
      images: 61,
      loggingDriver: 'json-file',
      cgroupDriver: 'systemd',
      cgroupVersion: '2',
      defaultRuntime: 'runc',
      runtimes: ['nvidia', 'runc'],
      liveRestore: false,
      securityOptions: ['apparmor', 'seccomp'],
      registryMirrors: [],
      insecureRegistries: ['lab:5000'],
      usesProxy: false,
      warnings: ['No swap limit support']
    }
  }
  const docked = agentHost('lab-1', connectedState, {
    agent: { version: '0.9.0', address: '192.0.2.10', duplicate: null, services: ['libvirt', 'engine'] }
  })
  const answer = (value: Promise<DockerEngine>) =>
    vi
      .mocked(getBff)
      .mockImplementation((url: string) =>
        url.endsWith('/engine') ? value : Promise.resolve(url.endsWith('/hosts') ? served : { hosts: [], machines: [] })
      )

  it('has a section only when the agent serves Docker', () => {
    renderOverview(docked)
    expect(screen.getByRole('link', { name: 'Docker engine' })).toHaveAttribute('href', '/admin/hosts/lab-1/docker')
  })

  it('has none for an agent without it, or while Docker is off', () => {
    renderOverview(agentHost('lab-1', connectedState)).unmount()
    renderHost(docked, true, 'overview', undefined, false)
    expect(screen.queryByRole('link', { name: 'Docker engine' })).toBeNull()
  })

  it('shows what the engine holds and how it is set up', async () => {
    answer(Promise.resolve(engine))
    renderHost(docked, true, 'docker')
    expect(await screen.findByRole('link', { name: '20' })).toHaveAttribute(
      'href',
      '/admin/docker/containers?host=lab-1'
    )
    expect(sections()).toEqual(['Engine', 'How containers run', 'Security and registries'])
    expect(screen.getByText('Docker warns')).toBeVisible()
    expect(screen.getByText('No swap limit support')).toBeVisible()
    const security = screen.getByRole('region', { name: 'Security and registries' })
    expect(security).toHaveTextContent('apparmorseccomp')
    expect(security).toHaveTextContent('Unchecked registrieslab:5000')
    expect(security).toHaveTextContent('Registry mirrorsNone')
    expect(screen.getByRole('region', { name: 'How containers run' })).toHaveTextContent('Cgroupsv2, systemd')
  })

  it('says that an older agent sends less', async () => {
    answer(Promise.resolve({ ...engine, details: null }))
    renderHost(docked, true, 'docker')
    expect(await screen.findByText('This agent sends less')).toBeVisible()
    expect(sections()).toEqual(['Engine'])
    expect(screen.getByText('overlay2')).toBeVisible()
  })

  it('says why Docker could not be read', async () => {
    answer(Promise.reject(new Error('gone')))
    renderHost(docked, true, 'docker')
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not read Docker')
  })
})

describe('the features of an agent', () => {
  const docked = agentHost('lab-1', connectedState, {
    agent: { version: '0.9.0', address: '192.0.2.10', duplicate: null, services: ['libvirt', 'engine'] }
  })

  it('turns the virtual machines or Docker of one agent off', async () => {
    vi.mocked(updateHostAction).mockResolvedValue(actionOk({ ...docked, virtualMachines: false }))
    renderHost(docked)
    expect(screen.getByRole('switch', { name: 'Docker' })).toBeChecked()
    fireEvent.click(screen.getByRole('switch', { name: 'Virtual machines' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(updateHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', virtualMachines: false }))
  })

  it('cannot turn on the Docker that an agent does not serve', () => {
    renderHost(agentHost('lab-1', connectedState))
    const docker = screen.getByRole('switch', { name: 'Docker' })
    expect(docker).not.toBeChecked()
    expect(docker).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText(/set up without Docker/)).toBeVisible()
  })

  it('offers only what is on in Rebroid, and nothing for the local host', () => {
    renderHost(localHost).unmount()
    expect(screen.queryByRole('heading', { name: 'Features' })).toBeNull()
    renderHost(docked, false)
    expect(screen.queryByRole('switch', { name: 'Virtual machines' })).toBeNull()
    expect(screen.getByRole('switch', { name: 'Docker' })).toBeInTheDocument()
  })

  it('shows neither machines nor Docker that are turned off', () => {
    renderOverview({ ...docked, virtualMachines: false, docker: false })
    expect(screen.queryByRole('link', { name: 'Docker engine' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'On this agent' })).toBeNull()
  })
})

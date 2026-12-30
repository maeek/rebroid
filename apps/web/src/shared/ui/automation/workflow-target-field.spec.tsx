import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { renderWithLocale } from '@/test/i18n'
import { useWorkflowRunTargets, WorkflowTargetField } from './workflow-target-field'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

beforeEach(() => vi.resetAllMocks())

function Field({ unavailable, type = 'android' }: { unavailable?: string; type?: WorkflowMachineType }) {
  const options = useWorkflowRunTargets({ type })
  return (
    <WorkflowTargetField
      options={options}
      value=''
      onValueChange={() => undefined}
      type={type}
      unavailable={unavailable}
      empty={<p>No machines</p>}
    />
  )
}

const renderField = (unavailable?: string, type?: WorkflowMachineType) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Field
        unavailable={unavailable}
        type={type}
      />
    </QueryClientProvider>
  )

it('shows loading, then retries a failed device lookup', async () => {
  vi.mocked(getBff)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ workflows: [], targets: [], missing: {} })
  renderField()
  expect(screen.getByRole('status')).toHaveTextContent('Loading machines…')
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No machines')).toBeInTheDocument()
  expect(getBff).toHaveBeenCalledTimes(2)
})

it('prefers the unavailable state over the device choices', async () => {
  vi.mocked(getBff).mockResolvedValue({
    workflows: [],
    targets: [{ id: 'phone', name: 'Shop phone', kind: 'managed' }],
    missing: {}
  })
  renderField('Workflow gone')
  expect(await screen.findByText('Workflow gone')).toBeInTheDocument()
})

it('lists devices in a combobox', async () => {
  vi.mocked(getBff).mockResolvedValue({
    workflows: [],
    targets: [{ id: 'phone', name: 'Shop phone', kind: 'managed' }],
    missing: {}
  })
  renderField()
  fireEvent.click(await screen.findByRole('combobox', { name: /Machine/ }))
  expect(await screen.findByRole('option', { name: /^Shop phone/ })).toBeInTheDocument()
})

const machines = [
  { kind: 'managed', id: 'phone', name: 'Shop phone', description: 'com.shop' },
  { kind: 'virtual-machine', hostId: 'lab', id: 'uuid', name: 'Build server', icon: null, description: 'Lab host' },
  { kind: 'virtual-machine', hostId: 'lab', id: 'free', name: 'Old server', icon: null, unowned: true },
  { kind: 'container', id: 'db', containerId: 'c1', name: 'db', description: 'postgres:18 · shop' },
  { kind: 'container-workspace', id: 'w1', name: 'Firefox', imageId: 'firefox', color: null, description: 'Browser' }
]

it('lists only the machines of the type, grouped by kind', async () => {
  const phone = { kind: 'external', id: 'usb', name: 'Lab phone' }
  vi.mocked(getBff).mockResolvedValue({ workflows: [], targets: [phone, ...machines], missing: {} })
  const groups = {
    android: ['Virtual devices', 'External devices'],
    docker: ['Docker containers'],
    'virtual-machine': ['Virtual machines'],
    'container-workspace': ['Apps and desktops']
  }
  const names = async (type: WorkflowMachineType) => {
    const { unmount } = renderField(undefined, type)
    fireEvent.click(await screen.findByRole('combobox', { name: /Machine/ }))
    const found = (await screen.findAllByRole('option')).map(option => option.textContent)
    const grouped = (group: string) =>
      within(screen.getByRole('group', { name: group }))
        .getAllByRole('option')
        .map(option => option.textContent)
    expect(groups[type].flatMap(grouped)).toEqual(found)
    unmount()
    return found
  }
  expect(await names('android')).toEqual([
    expect.stringMatching(/^Shop phone.*com\.shop/),
    expect.stringMatching(/^Lab phone/)
  ])
  expect(await names('virtual-machine')).toEqual([
    expect.stringMatching(/^Build server.*Lab host/),
    expect.stringMatching(/^Old server/)
  ])
  expect(await names('docker')).toEqual([expect.stringMatching(/^db.*postgres:18 · shop/)])
  expect(await names('container-workspace')).toEqual([expect.stringMatching(/Firefox.*Browser/)])
})

it.each([
  [{ verified: true }, 'Zweryfikowane połączenie'],
  [{ verified: false, connectsForWorkflows: true }, 'Przepływy same je łączą'],
  [{ verified: false }, 'Wymaga weryfikacji']
])('says in the language of the account how a workflow reaches a phone: %o', async (connection, text) => {
  vi.mocked(getBff).mockResolvedValue({
    workflows: [],
    targets: [{ kind: 'external', id: 'phone', name: 'Lab phone', description: 'TCP · phone', connection }],
    missing: {}
  })
  renderWithLocale(
    <QueryClientProvider client={new QueryClient()}>
      <Field />
    </QueryClientProvider>,
    'pl'
  )
  fireEvent.click(await screen.findByRole('combobox', { name: /Maszyna/ }))
  expect(await screen.findByRole('option', { name: /^Lab phone/ })).toHaveTextContent(`TCP · phone · ${text}`)
})

it('is empty when the account has machines of other types only', async () => {
  vi.mocked(getBff).mockResolvedValue({ workflows: [], targets: machines.slice(1), missing: {} })
  renderField()
  expect(await screen.findByText('No machines')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Set an owner' })).not.toBeInTheDocument()
})

it('shows a machine without an owner disabled, with a way to set one', async () => {
  vi.mocked(getBff).mockResolvedValue({ workflows: [], targets: machines, missing: {} })
  renderField(undefined, 'virtual-machine')
  expect(await screen.findByRole('link', { name: 'Set an owner' })).toHaveAttribute(
    'href',
    '/admin/virtual-machines/machines'
  )
  fireEvent.click(screen.getByRole('combobox', { name: /Machine/ }))
  const unowned = await screen.findByRole('option', { name: /^Old server/ })
  expect(unowned).toHaveAttribute('aria-disabled', 'true')
  expect(unowned).toHaveTextContent('This machine has no owner')
})

describe('when the machines of the type cannot be read', () => {
  const failed = 'Could not load virtual machines'
  const answer = (targets: object[]) => ({ workflows: [], targets, missing: { 'virtual-machine': 'failed' } })

  it('offers a retry beside what could be read', async () => {
    vi.mocked(getBff)
      .mockResolvedValueOnce(answer([machines[1]]))
      .mockResolvedValue({ workflows: [], targets: machines, missing: {} })
    renderField(undefined, 'virtual-machine')
    expect(await screen.findByText(failed)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Machine/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByText(failed)).not.toBeInTheDocument())
  })

  it('does not claim that there are no machines', async () => {
    vi.mocked(getBff).mockResolvedValue(answer([machines[0]]))
    renderField(undefined, 'virtual-machine')
    expect(await screen.findByText(failed)).toBeInTheDocument()
    expect(screen.queryByText('No machines')).not.toBeInTheDocument()
  })

  it('says nothing for a workflow of another type', async () => {
    vi.mocked(getBff).mockResolvedValue(answer([machines[0]]))
    renderField()
    expect(await screen.findByRole('combobox', { name: /Machine/ })).toBeInTheDocument()
    expect(screen.queryByText(failed)).not.toBeInTheDocument()
  })

  it('names the containers when those are what is missing', async () => {
    vi.mocked(getBff).mockResolvedValue({ workflows: [], targets: machines.slice(0, 3), missing: { docker: 'failed' } })
    renderField(undefined, 'docker')
    expect(await screen.findByText('Could not load containers')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(screen.queryByText('No machines')).not.toBeInTheDocument()
  })

  it.each([
    ['failed', 'Could not load containers', null, true],
    ['containerEngineAway', 'Could not load containers', 'The container engine does not answer.', true],
    ['containersUnidentified', 'Could not load containers', /^Rebroid cannot tell which containers are its own/, false],
    ['dockerOff', 'No containers available', /^Docker is turned off or not available/, false],
    ['notAllowed', 'No containers available', 'Only administrators can run workflows on Docker containers.', false]
  ])('says why containers are missing: %s', async (reason, title, description, retry) => {
    vi.mocked(getBff).mockResolvedValue({ workflows: [], targets: machines.slice(0, 3), missing: { docker: reason } })
    renderField(undefined, 'docker')
    expect(await screen.findByText(title)).toBeInTheDocument()
    if (description) expect(screen.getByText(description)).toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: 'Retry' })).toHaveLength(retry ? 1 : 0)
    expect(screen.queryByText('No machines')).not.toBeInTheDocument()
  })
})

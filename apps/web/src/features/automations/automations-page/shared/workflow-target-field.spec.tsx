import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useWorkflowRunTargets, WorkflowTargetField } from './workflow-target-field'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

beforeEach(() => vi.resetAllMocks())

function Field({ unavailable, runsOn = ['device'] }: { unavailable?: string; runsOn?: WorkflowTargetKind[] }) {
  const options = useWorkflowRunTargets(['workflow-target-field-spec'])
  return (
    <WorkflowTargetField
      options={options}
      value=''
      onValueChange={() => undefined}
      runsOn={runsOn}
      unavailable={unavailable}
      empty={<p>No machines</p>}
    />
  )
}

const renderField = (unavailable?: string, runsOn?: WorkflowTargetKind[]) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Field
        unavailable={unavailable}
        runsOn={runsOn}
      />
    </QueryClientProvider>
  )

it('shows loading, then retries a failed device lookup', async () => {
  vi.mocked(getBff).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ workflows: [], targets: [] })
  renderField()
  expect(screen.getByRole('status')).toHaveTextContent('Loading machines…')
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No machines')).toBeInTheDocument()
  expect(getBff).toHaveBeenCalledTimes(2)
})

it('prefers the unavailable state over the device choices', async () => {
  vi.mocked(getBff).mockResolvedValue({
    workflows: [],
    targets: [{ id: 'phone', name: 'Shop phone', kind: 'managed' }]
  })
  renderField('Workflow gone')
  expect(await screen.findByText('Workflow gone')).toBeInTheDocument()
})

it('lists devices in a combobox', async () => {
  vi.mocked(getBff).mockResolvedValue({
    workflows: [],
    targets: [{ id: 'phone', name: 'Shop phone', kind: 'managed' }]
  })
  renderField()
  fireEvent.click(await screen.findByRole('combobox', { name: /Machine/ }))
  expect(await screen.findByRole('option', { name: /^Shop phone/ })).toBeInTheDocument()
})

const machines = [
  { kind: 'managed', id: 'phone', name: 'Shop phone', description: 'com.shop' },
  { kind: 'virtual-machine', hostId: 'lab', id: 'uuid', name: 'Build server', icon: null, description: 'Lab host' },
  { kind: 'virtual-machine', hostId: 'lab', id: 'free', name: 'Old server', icon: null, unowned: true }
]

it('groups machines by kind and says why one cannot run the workflow', async () => {
  vi.mocked(getBff).mockResolvedValue({ workflows: [], targets: machines })
  renderField(undefined, ['virtual-machine'])
  fireEvent.click(await screen.findByRole('combobox', { name: /Machine/ }))
  const device = await screen.findByRole('option', { name: /^Shop phone/ })
  expect(device).toHaveAttribute('aria-disabled', 'true')
  expect(device).toHaveTextContent('This workflow has steps a device cannot run')
  const server = screen.getByRole('option', { name: /^Build server/ })
  expect(server).not.toHaveAttribute('aria-disabled', 'true')
  expect(server).toHaveTextContent('Lab host')
  expect(screen.getByRole('group', { name: 'Virtual devices' })).toContainElement(device)
  expect(screen.getByRole('group', { name: 'Virtual machines' })).toContainElement(server)
})

it('shows a machine without an owner disabled, with a way to set one', async () => {
  vi.mocked(getBff).mockResolvedValue({ workflows: [], targets: machines })
  renderField(undefined, ['device', 'virtual-machine'])
  expect(await screen.findByRole('link', { name: 'Set an owner' })).toHaveAttribute(
    'href',
    '/admin/virtual-machines/machines'
  )
  fireEvent.click(screen.getByRole('combobox', { name: /Machine/ }))
  const unowned = await screen.findByRole('option', { name: /^Old server/ })
  expect(unowned).toHaveAttribute('aria-disabled', 'true')
  expect(unowned).toHaveTextContent('This machine has no owner')
})

it('gives the steps as the reason, not the owner, when a machine without one could not run them anyway', async () => {
  vi.mocked(getBff).mockResolvedValue({ workflows: [], targets: machines })
  renderField()
  fireEvent.click(await screen.findByRole('combobox', { name: /Machine/ }))
  expect(await screen.findByRole('option', { name: /^Old server/ })).toHaveTextContent(
    'This workflow has steps a virtual machine cannot run'
  )
  expect(screen.queryByRole('link', { name: 'Set an owner' })).not.toBeInTheDocument()
})

describe('when the virtual machines cannot be read', () => {
  const failed = 'Could not load virtual machines'
  const answer = (targets: object[]) => ({ workflows: [], targets, virtualMachinesUnavailable: true })

  it('offers the devices beside a retry', async () => {
    vi.mocked(getBff)
      .mockResolvedValueOnce(answer([machines[0]]))
      .mockResolvedValue({ workflows: [], targets: machines })
    renderField(undefined, ['device', 'virtual-machine'])
    expect(await screen.findByText(failed)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Machine/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByText(failed)).not.toBeInTheDocument())
  })

  it('does not claim that there are no machines', async () => {
    vi.mocked(getBff).mockResolvedValue(answer([]))
    renderField(undefined, ['virtual-machine'])
    expect(await screen.findByText(failed)).toBeInTheDocument()
    expect(screen.queryByText('No machines')).not.toBeInTheDocument()
  })

  it('says nothing for a workflow that no virtual machine can run', async () => {
    vi.mocked(getBff).mockResolvedValue(answer([machines[0]]))
    renderField()
    expect(await screen.findByRole('combobox', { name: /Machine/ })).toBeInTheDocument()
    expect(screen.queryByText(failed)).not.toBeInTheDocument()
  })
})

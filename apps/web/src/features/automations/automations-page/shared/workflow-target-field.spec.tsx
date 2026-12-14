import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useWorkflowTargetOptions, WorkflowTargetField } from './workflow-target-field'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

beforeEach(() => vi.resetAllMocks())

function Field({ unavailable }: { unavailable?: string }) {
  const options = useWorkflowTargetOptions(['workflow-target-field-spec'])
  return (
    <WorkflowTargetField
      options={options}
      value=''
      onValueChange={() => undefined}
      label='Device'
      placeholder='Choose a device'
      unavailable={unavailable}
      empty={<p>No devices</p>}
    />
  )
}

const renderField = (unavailable?: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Field unavailable={unavailable} />
    </QueryClientProvider>
  )

it('shows loading, then retries a failed device lookup', async () => {
  vi.mocked(getBff).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ workflows: [], targets: [] })
  renderField()
  expect(screen.getByRole('status')).toHaveTextContent('Loading devices…')
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No devices')).toBeInTheDocument()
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
  fireEvent.click(await screen.findByRole('combobox', { name: /Device/ }))
  expect(await screen.findByRole('option', { name: /^Shop phone/ })).toBeInTheDocument()
})

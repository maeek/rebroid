import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { AutomationTracesSection } from './automation-traces-section'
import type { AutomationRunHistoryRow, WorkflowMachine } from '@/shared/contracts/automation'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  usePathname: () => '/automations/runs',
  useRouter: () => ({ push, replace: push, prefetch: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/lib/navigation/back-layers', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/navigation/back-layers')>()),
  afterClosingBackEntry: (fn: () => void) => fn()
}))

const uuid = '7d1c0c5e-0000-4000-8000-000000000001'
const machines: WorkflowMachine[] = [
  { kind: 'managed', id: 'app', name: 'Pixel' },
  { kind: 'virtual-machine', hostId: 'attic', id: uuid, name: 'Old copy', icon: null },
  { kind: 'virtual-machine', hostId: 'lab', id: uuid, name: 'Build server', icon: null }
]
const run: AutomationRunHistoryRow = {
  id: 'run-1',
  automationId: 'workflow-1',
  targetKind: 'virtual-machine',
  targetHostId: 'lab',
  targetDeviceId: uuid,
  targetProfileMode: null,
  targetProfileName: null,
  trigger: 'manual',
  status: 'success',
  startedAt: '2026-11-01T00:00:00Z',
  completedAt: '2026-11-01T00:01:00Z',
  createdAt: '2026-11-01T00:00:00Z',
  error: null,
  stepCount: 1,
  completedSteps: 1,
  failedSteps: 0
}

const renderSection = (gridQuery = {}, workflowNames?: Record<string, string>) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AutomationTracesSection
        applications={machines}
        runs={[run]}
        gridQuery={gridQuery}
        workflowNames={workflowNames}
      />
    </QueryClientProvider>
  )

beforeEach(() => push.mockReset())

it('shows a run on a virtual machine by the name on its host, without a profile', () => {
  renderSection()
  expect(screen.getByRole('link', { name: 'Build server' })).toHaveAttribute('href', `/machines/vm/lab/${uuid}`)
  expect(screen.getByText('Virtual machine')).toBeVisible()
  expect(screen.queryByText(/default/)).toBeNull()
})

it('filters by a virtual machine with its host in the address', async () => {
  renderSection({ targetDeviceId: uuid, targetHostId: 'attic' })
  fireEvent.click(screen.getByRole('button', { name: 'Filters (1)' }))
  const field = await screen.findByRole('combobox', { name: 'Target' })
  expect(field).toHaveTextContent('Old copy')
  fireEvent.click(field)
  const choose = (await screen.findAllByRole('option', { name: 'Build server' })).at(-1)!
  fireEvent.pointerDown(choose, { pointerType: 'mouse' })
  fireEvent.click(choose)
  const params = new URL(String(push.mock.lastCall?.[0]), 'https://rebroid.test').searchParams
  expect([params.get('targetDeviceId'), params.get('targetHostId')]).toEqual([uuid, 'lab'])
})

it('stacks a run under its workflow in two rows, all that a card on a phone has room for', () => {
  renderSection({}, { 'workflow-1': 'Nightly restart' })
  // eslint-disable-next-line testing-library/no-node-access -- The card lays out the direct children.
  const stack = screen.getByRole('link', { name: 'Nightly restart' }).parentElement
  // eslint-disable-next-line testing-library/no-node-access
  expect(stack?.childElementCount).toBe(2)
  expect(stack).toContainElement(screen.getByRole('link', { name: /^Run run-1/ }))
})

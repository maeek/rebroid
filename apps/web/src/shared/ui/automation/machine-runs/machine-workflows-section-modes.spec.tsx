import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { WorkflowStepToolsContext, type WorkflowStepToolsTarget } from '@/shared/ui/automation/workflow-step-tools'
import { MachineWorkflowsSection } from './machine-workflows-section'

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/machines/android/reports',
  useSearchParams: () => new URLSearchParams({ view: 'workflows' })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const machineName = (machine: WorkflowStepToolsTarget) => {
  if ('deviceId' in machine) return machine.deviceId
  return machine.kind === 'virtual-machine' ? machine.uuid : machine.id
}

const TrySteps = (machine: WorkflowStepToolsTarget) => <p>Trying steps on {machineName(machine)}</p>

const renderSection = (stepTarget?: WorkflowStepToolsTarget) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WorkflowStepToolsContext.Provider value={{ TrySteps, RecordSteps: () => <p>Recording steps</p> }}>
        <MachineWorkflowsSection
          endpoint='/api/bff/devices/reports/workflow-runs'
          canViewFullTrace
          stepTarget={stepTarget}
        />
      </WorkflowStepToolsContext.Provider>
    </QueryClientProvider>
  )

it('lands on run history and opens the step tools from its icon buttons', async () => {
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
  renderSection({ deviceId: 'reports', external: false, ready: true })

  expect(screen.getByRole('heading', { name: 'Run history' })).toBeVisible()
  expect(screen.queryByRole('radio')).toBeNull()

  const tryStep = screen.getByRole('button', { name: 'Try a step' })
  fireEvent.click(tryStep)
  expect(screen.getByText('Trying steps on reports')).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Run history' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Run history' }))
  expect(screen.queryByText('Trying steps on reports')).toBeNull()
  expect(screen.getByRole('heading', { name: 'Run history' })).toBeVisible()
  await waitFor(() => expect(tryStep).toHaveFocus())

  fireEvent.click(screen.getByRole('button', { name: 'Record steps' }))
  expect(screen.getByText('Recording steps')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Run history' })).toHaveFocus()
})

it('keeps only run history for accounts that may not edit workflows', () => {
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
  renderSection()

  expect(screen.queryByRole('button', { name: 'Try a step' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Record steps' })).toBeNull()
})

it('offers to try steps on a virtual machine, but not to record them', () => {
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
  renderSection({ kind: 'virtual-machine', hostId: 'lab', uuid: 'web' })

  expect(screen.queryByRole('button', { name: 'Record steps' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Try a step' }))
  expect(screen.getByText('Trying steps on web')).toBeVisible()
})

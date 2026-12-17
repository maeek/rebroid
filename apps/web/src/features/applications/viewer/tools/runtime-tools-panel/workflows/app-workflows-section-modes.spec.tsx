import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { WorkflowStepToolsContext } from '@/shared/ui/automation/workflow-step-tools'
import { AppWorkflowsSection } from './app-workflows-section'

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/machines/android/reports',
  useSearchParams: () => new URLSearchParams({ view: 'workflows' })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const TrySteps = vi.fn(({ deviceId, ready }: { deviceId: string; ready: boolean }) => (
  <p>
    Trying steps on {deviceId} {ready ? 'now' : 'later'}
  </p>
))

const renderSection = (stepTarget?: { external: boolean; ready: boolean }) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WorkflowStepToolsContext.Provider value={{ TrySteps, RecordSteps: () => <p>Recording steps</p> }}>
        <AppWorkflowsSection
          appId='reports'
          canViewFullTrace
          launch={null}
          stepTarget={stepTarget}
        />
      </WorkflowStepToolsContext.Provider>
    </QueryClientProvider>
  )

it('lands on run history and opens the step tools from its icon buttons', async () => {
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
  renderSection({ external: false, ready: true })

  expect(screen.getByRole('heading', { name: 'Run history' })).toBeVisible()
  expect(screen.queryByRole('radio')).toBeNull()

  const tryStep = screen.getByRole('button', { name: 'Try a step' })
  fireEvent.click(tryStep)
  expect(screen.getByText('Trying steps on reports now')).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Run history' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Run history' }))
  expect(screen.queryByText('Trying steps on reports now')).toBeNull()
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

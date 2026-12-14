import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { WorkflowStepToolsContext } from '@/shared/ui/automation/workflow-step-tools'
import { AppWorkflowsSection } from './app-workflows-section'

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/devices/reports',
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

it('switches between run history and trying single steps on the device', () => {
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
  renderSection({ external: false, ready: true })

  fireEvent.click(screen.getByRole('radio', { name: 'Try steps' }))

  expect(screen.getByText('Trying steps on reports now')).toBeVisible()
  expect(screen.getByRole('radio', { name: 'Runs' })).not.toBeChecked()

  fireEvent.click(screen.getByRole('radio', { name: 'Record' }))
  expect(screen.getByText('Recording steps')).toBeVisible()
})

it('keeps only run history for accounts that may not edit workflows', () => {
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
  renderSection()

  expect(screen.queryByRole('radio', { name: 'Try steps' })).toBeNull()
  expect(screen.queryByRole('radio', { name: 'Record' })).toBeNull()
})

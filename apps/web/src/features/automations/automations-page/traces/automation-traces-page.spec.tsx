import { render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { previewRun } from '@/shared/testing/automation-preview'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubViewport } from '@/shared/testing/viewport'
import { AutomationTracesPage } from './automation-traces-page'
import type { AutomationRun } from '@/shared/contracts/automation'

vi.mock('next/navigation', () => ({
  usePathname: () => '/automations/workflows/workflow-1/runs/run-1',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

beforeEach(() => {
  stubViewport('phone')
  vi.mocked(getBff).mockImplementation(() => new Promise(() => undefined))
})

const show = (status: AutomationRun['status'], automation: { id: string; name: string } | null) =>
  render(
    <AutomationTracesPage
      applications={[]}
      automation={automation}
      canRun
      runs={[]}
      initialRun={previewRun({ automationId: 'workflow-1', status })}
      selectedRunId='run-1'
    />,
    { wrapper: QueryClientWrapper }
  )

it('offers to stop a run, and to run the workflow again once it has ended, in the bar of a phone', () => {
  const workflow = { id: 'workflow-1', name: 'Nightly restart' }
  const { unmount } = show('running', workflow)
  const active = within(screen.getByRole('toolbar', { name: 'Page actions' }))
  expect(active.getByRole('link', { name: 'Back to Workflows' })).toHaveAttribute('href', '/automations/workflows')
  expect(active.getByRole('link', { name: 'Edit workflow' })).toHaveAttribute(
    'href',
    '/automations/workflows/workflow-1'
  )
  expect(active.getByRole('button', { name: 'Stop run' })).toBeEnabled()
  expect(active.queryByRole('button', { name: 'Run' })).toBeNull()
  unmount()

  show('success', workflow)
  const ended = within(screen.getByRole('toolbar', { name: 'Page actions' }))
  expect(ended.getByRole('button', { name: 'Run' })).toBeEnabled()
  expect(ended.queryByRole('button', { name: 'Stop run' })).toBeNull()
})

it('keeps the stop button in the page where the workflow is gone', () => {
  show('running', null)
  expect(screen.queryByRole('toolbar', { name: 'Page actions' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Stop run' })).toBeEnabled()
})

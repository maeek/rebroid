import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { updateScheduledTaskAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { AutomaticCheckSettings } from './automatic-check-settings'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/scheduled-tasks/actions', () => ({ updateScheduledTaskAction: vi.fn() }))

const task = { id: 'task-1', enabled: false, cronExpression: '0 */6 * * *', nextRunAt: null } as ScheduledTask

const open = async (stored: ScheduledTask) => {
  vi.mocked(getBff).mockResolvedValue(stored)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AutomaticCheckSettings />
    </QueryClientProvider>
  )
  expect(getBff).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Automatic checks' }))
  return screen.findByRole('switch', { name: 'Check automatically' })
}

beforeEach(() => vi.resetAllMocks())

it('turns automatic checks on at once', async () => {
  vi.mocked(updateScheduledTaskAction).mockResolvedValue({
    ok: true,
    requestId: 'request-1',
    data: { ...task, enabled: true, nextRunAt: '2026-12-30T00:00:00.000Z' }
  })
  const toggle = await open(task)
  expect(toggle).not.toBeChecked()
  expect(screen.getByRole('combobox', { name: 'How often' })).toBeDisabled()

  fireEvent.click(toggle)
  await waitFor(() => expect(toggle).toBeChecked())
  expect(updateScheduledTaskAction).toHaveBeenCalledExactlyOnceWith({ id: 'task-1', input: { enabled: true } })
  expect(screen.getByRole('combobox', { name: 'How often' })).toBeEnabled()
  expect(screen.getByText(/^Next check /)).toBeVisible()
})

it('shows a schedule that was written on the page of maintenance tasks', async () => {
  await open({ ...task, enabled: true, cronExpression: '15 2 * * 1' })
  expect(screen.getByRole('combobox', { name: 'How often' })).toHaveTextContent('Own schedule (15 2 * * 1)')
})

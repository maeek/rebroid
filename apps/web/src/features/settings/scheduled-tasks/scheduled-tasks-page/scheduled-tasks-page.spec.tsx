import type { ReactElement } from 'react'
import { fireEvent, render as renderTree, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { runScheduledTaskNowAction, updateScheduledTaskAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { ScheduledTasksPage } from './scheduled-tasks-page'
import { schedulerPreviewActions, schedulerPreviewTasks } from './scheduled-tasks-preview'

const render = (ui: ReactElement) => renderTree(ui, { wrapper: QueryClientWrapper })

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

vi.mock('@/server/orchestrator/scheduled-tasks/actions', () => ({
  createScheduledTaskAction: vi.fn(),
  deleteScheduledTaskAction: vi.fn(),
  runScheduledTaskNowAction: vi.fn(),
  updateScheduledTaskAction: vi.fn()
}))

const renderPage = () =>
  render(
    <ScheduledTasksPage
      initialActions={schedulerPreviewActions}
      initialTasks={schedulerPreviewTasks}
    />
  )

describe('Scheduler page', () => {
  it('opens a named task for editing and preserves built-in restrictions', async () => {
    renderPage()
    const task = screen.getByRole('button', { name: 'Clean orphaned APK files' })
    const row = screen.getByRole('row', { name: /Clean orphaned APK files/ })
    expect(within(row).getAllByText('Clean orphaned APK files')).toHaveLength(1)
    expect(within(row).queryByText('Enabled')).toBeNull()
    fireEvent.click(task)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/Name/)).toBeDisabled()
    expect(within(dialog).getByRole('combobox', { name: 'Action' })).toBeDisabled()
    expect(within(dialog).getByRole('switch', { name: 'Enabled' })).toBeChecked()
  })

  it('shows the running task and counts settled requests in a mixed batch', async () => {
    const first = schedulerPreviewTasks[0]
    const second = schedulerPreviewTasks.at(-1)!
    const request = Promise.withResolvers<Awaited<ReturnType<typeof runScheduledTaskNowAction>>>()
    const remaining = Promise.withResolvers<Awaited<ReturnType<typeof runScheduledTaskNowAction>>>()
    vi.mocked(runScheduledTaskNowAction).mockReturnValueOnce(request.promise).mockReturnValueOnce(remaining.promise)
    renderPage()
    const firstRow = screen.getByRole('row', { name: new RegExp(first.name) })
    const secondRow = screen.getByRole('row', { name: new RegExp(second.name) })
    fireEvent.click(within(firstRow).getByRole('checkbox'))
    fireEvent.click(within(secondRow).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(screen.getByRole('button', { name: '0 of 2 finished' })).toBeDisabled()
    expect(within(firstRow).getByRole('status', { name: `Running ${first.name}` })).toBeVisible()

    request.resolve(actionOk({ ...first, lastStatus: 'success' }))
    expect(await screen.findByRole('button', { name: '1 of 2 finished' })).toBeDisabled()
    expect(within(secondRow).getByRole('status', { name: `Running ${second.name}` })).toBeVisible()
    remaining.resolve(actionError({ code: 'conflict', message: 'Already running', status: 409 }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: 'danger',
          description: `1 succeeded, 1 failed. ${second.name} is already running.`
        })
      )
    )
  })

  it('updates availability from the row and keeps the switch in sync', async () => {
    const task = schedulerPreviewTasks[0]
    vi.mocked(updateScheduledTaskAction).mockResolvedValue(actionOk({ ...task, enabled: false, nextRunAt: null }))
    renderPage()
    fireEvent.click(screen.getByRole('switch', { name: 'Disable Clean orphaned APK files' }))
    await waitFor(() => expect(updateScheduledTaskAction).toHaveBeenCalledWith(task.id, { enabled: false }))
    expect(await screen.findByRole('switch', { name: 'Enable Clean orphaned APK files' })).not.toBeChecked()
  })

  it('shows and saves image build history retention on the built-in task', async () => {
    const task = {
      ...schedulerPreviewTasks[0],
      id: 'build-history',
      name: 'Image build history retention',
      actionType: 'clean_image_build_history',
      payload: { retentionDays: 30 }
    } as const
    vi.mocked(updateScheduledTaskAction).mockResolvedValue(actionOk({ ...task, payload: { retentionDays: 60 } }))
    render(
      <ScheduledTasksPage
        initialActions={[{ type: task.actionType, label: task.name, description: 'Remove old completed builds.' }]}
        initialTasks={[task]}
      />
    )

    const row = screen.getByRole('row', { name: /Image build history retention/ })
    expect(within(row).getByText('Built-in · 30 days')).toBeVisible()
    fireEvent.click(within(row).getByRole('button', { name: task.name }))
    const dialog = await screen.findByRole('dialog')
    const retention = within(dialog).getByRole('spinbutton', { name: 'Keep completed image builds for' })
    expect(retention).toHaveValue(30)
    fireEvent.change(retention, { target: { value: '60' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(updateScheduledTaskAction).toHaveBeenCalledWith(
        task.id,
        expect.objectContaining({ payload: { retentionDays: 60 } })
      )
    )
    expect(await screen.findByText('Built-in · 60 days')).toBeVisible()
  })

  it('shows availability only on the switch and avoids repeating built-in action names', () => {
    renderPage()
    const paused = screen.getByRole('row', { name: /Full Docker cleanup/ })
    expect(within(paused).getByRole('switch', { name: 'Enable Full Docker cleanup' })).not.toBeChecked()
    expect(within(paused).queryByText('Paused')).toBeNull()
    expect(within(paused).queryByText('Full cleanup')).toBeNull()
    expect(within(paused).getByLabelText('No scheduled run')).toHaveTextContent('—')
    expect(within(paused).getByText('Day 1 of each month')).toBeVisible()
    expect(within(paused).getByText('05:00')).toBeVisible()
    const imageTask = screen.getByRole('row', { name: /Prune Docker images/ })
    expect(within(imageTask).getByText('Built-in')).toBeVisible()
    expect(within(imageTask).queryByText('Prune images')).toBeNull()
  })

  it('keeps long failure output out of rows while making the full error accessible', async () => {
    renderPage()
    const task = schedulerPreviewTasks.at(-1)!
    const row = screen.getByRole('row', { name: /Weekend image cleanup/ })
    expect(within(row).queryByText(task.lastError!)).toBeNull()
    fireEvent.click(within(row).getByRole('button', { name: `View failed run for ${task.name}` }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(task.lastError!)).toBeVisible()
    expect(within(dialog).getByRole('heading', { name: 'Last run failed' })).toBeVisible()
    expect(within(dialog).queryByRole('textbox')).toBeNull()
  })

  it('saves a custom task rename without sending the old schedule or action options', async () => {
    const task = schedulerPreviewTasks.at(-1)!
    vi.mocked(updateScheduledTaskAction).mockResolvedValue(actionOk({ ...task, name: 'Sunday cleanup' }))
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: task.name }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/Name/), { target: { value: 'Sunday cleanup' } })
    expect(within(dialog).getByRole('switch', { name: 'Dangling images only' })).not.toBeChecked()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(updateScheduledTaskAction).toHaveBeenCalledWith(task.id, { name: 'Sunday cleanup' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Sunday cleanup' })).toBeVisible()
  })

  it('groups tasks by purpose and runs safe tasks straight from the row', async () => {
    const task = schedulerPreviewTasks.find(item => item.actionType === 'clean_orphaned_apk_files')!
    vi.mocked(runScheduledTaskNowAction).mockResolvedValue(actionOk({ ...task, lastStatus: 'success' }))
    renderPage()
    for (const group of ['Docker cleanup', 'Data retention', 'Integrity', 'Custom tasks'])
      expect(screen.getByText(group, { exact: true })).toBeVisible()
    expect(screen.queryByLabelText('Maintenance tasks summary')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: `Run ${task.name} now` }))
    await waitFor(() => expect(runScheduledTaskNowAction).toHaveBeenCalledWith(task.id))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('asks before running a task that deletes Docker data', async () => {
    vi.mocked(runScheduledTaskNowAction).mockClear()
    const task = schedulerPreviewTasks.find(item => item.actionType === 'prune_all')!
    vi.mocked(runScheduledTaskNowAction).mockResolvedValue(actionOk({ ...task, lastStatus: 'success' }))
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: `Run ${task.name} now` }))
    const dialog = await screen.findByRole('dialog', { name: `Run “${task.name}” now?` })
    expect(dialog).toHaveAccessibleDescription(/Data in removed containers and volumes is lost/)
    expect(runScheduledTaskNowAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run now' }))
    await waitFor(() => expect(runScheduledTaskNowAction).toHaveBeenCalledWith(task.id))
  })

  it('shows groups, counts and retention in Polish', () => {
    renderWithLocale(
      <ScheduledTasksPage
        initialActions={schedulerPreviewActions}
        initialTasks={schedulerPreviewTasks}
      />,
      'pl',
      { wrapper: QueryClientWrapper }
    )
    for (const group of ['Czyszczenie Dockera', 'Przechowywanie danych', 'Integralność', 'Zadania niestandardowe'])
      expect(screen.getByText(group, { exact: true })).toBeVisible()
    expect(screen.getByText(/5 zadań · zaplanowane: 3 · wstrzymane: 2\./)).toBeVisible()
    expect(screen.getByText('1 zadanie nie powiodło się przy ostatnim uruchomieniu')).toBeVisible()
  })

  it('shows the retention period in Polish', () => {
    const task = {
      ...schedulerPreviewTasks[0],
      id: 'build-history',
      name: 'Image build history retention',
      actionType: 'clean_image_build_history',
      payload: { retentionDays: 22 }
    } as const
    renderWithLocale(
      <ScheduledTasksPage
        initialActions={[]}
        initialTasks={[task]}
      />,
      'pl',
      { wrapper: QueryClientWrapper }
    )
    const row = screen.getByRole('row', { name: /Image build history retention/ })
    expect(within(row).getByText('Wbudowane · 22 dni')).toBeVisible()
    expect(
      within(row).getByRole('button', { name: 'Uruchom teraz zadanie Image build history retention' })
    ).toBeVisible()
  })
})

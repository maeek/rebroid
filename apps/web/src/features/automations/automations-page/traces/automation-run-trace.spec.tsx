import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { previewRun, previewRunEvent } from '@/shared/testing/automation-preview'
import { renderWithLocale } from '@/test/i18n'
import { AutomationRunTrace } from './automation-run-trace'
import type { AutomationRun, AutomationRunEvent } from '@/shared/contracts/automation'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const run: AutomationRun = previewRun({
  automationId: 'workflow-1',
  ownerUserId: 'owner',
  targetDeviceId: 'app',
  targetProfileMode: 'temporary',
  startedAt: '2026-11-01T00:00:00Z',
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z'
})

describe('workflow trace cancellation', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getBff).mockImplementation(() => new Promise(() => undefined))
  })

  it('keeps an accepted cancellation pending when the follow-up read fails', async () => {
    const refresh = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('Temporary read failure'))
    vi.mocked(sendBff).mockResolvedValue(run)
    const { rerender } = render(
      <AutomationRunTrace
        run={run}
        refresh={refresh}
        showTargetId={false}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Stop run' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(sendBff).toHaveBeenCalledExactlyOnceWith('/api/bff/automations/runs/run-1/cancel', {})
    expect(screen.getByRole('button', { name: 'Stopping…' })).toBeDisabled()
    expect(toast).not.toHaveBeenCalled()

    rerender(
      <AutomationRunTrace
        run={{ ...run, status: 'canceled' }}
        refresh={refresh}
        showTargetId={false}
      />
    )
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull()
  })

  it('keeps a previous run’s delayed cancellation response out of the selected run', async () => {
    const pending = Promise.withResolvers<AutomationRun>()
    vi.mocked(sendBff).mockReturnValue(pending.promise)
    const refresh = vi.fn().mockResolvedValue(undefined)
    const view = (id: string) => (
      <AutomationRunTrace
        run={{ ...run, id }}
        refresh={refresh}
        showTargetId={false}
      />
    )
    const { rerender } = render(view('first'))
    fireEvent.click(screen.getByRole('button', { name: 'Stop run' }))
    rerender(view('second'))
    await act(async () => {
      pending.reject(new Error('Unavailable'))
      await pending.promise.catch(() => undefined)
    })
    expect(toast).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Stop run' })).toBeEnabled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('allows retry after a failed stop request', async () => {
    const refresh = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    vi.mocked(sendBff).mockRejectedValue(new Error('Unavailable'))
    render(
      <AutomationRunTrace
        run={run}
        refresh={refresh}
        showTargetId={false}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Stop run' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Could not stop workflow run', variant: 'danger' })
      )
    )
    expect(screen.getByRole('button', { name: 'Stop run' })).toBeEnabled()
    expect(refresh).not.toHaveBeenCalled()
  })
})

describe('a run on a virtual machine', () => {
  const machineRun: AutomationRun = {
    ...run,
    targetKind: 'virtual-machine',
    targetHostId: 'lab',
    targetProfileMode: null,
    startedAt: null
  }
  const event = (type: AutomationRunEvent['type'], data: AutomationRunEvent['data']): AutomationRunEvent =>
    previewRunEvent({
      runId: run.id,
      ownerUserId: 'owner',
      type,
      message: 'Event',
      data,
      createdAt: '2026-11-01T00:00:01Z'
    })
  const show = (shown: AutomationRun, events: AutomationRunEvent[]) => {
    vi.mocked(getBff).mockResolvedValue({ events, hasMore: false })
    render(
      <AutomationRunTrace
        run={shown}
        refresh={vi.fn()}
        showTargetId={false}
      />
    )
  }

  it('says that the virtual machine is checked, not an app and its profile', async () => {
    show({ ...machineRun, status: 'queued' }, [event('run.preparing', { phase: 'checking-virtual-machine' })])
    expect(await screen.findByText('Checking the virtual machine…')).toBeVisible()
  })

  it('says that the container is checked', async () => {
    show({ ...machineRun, targetKind: 'container', status: 'queued' }, [
      event('run.preparing', { phase: 'checking-container' })
    ])
    expect(await screen.findByText('Checking the container…')).toBeVisible()
  })

  it('says that the container of a workspace is checked', async () => {
    show({ ...machineRun, targetKind: 'container-workspace', status: 'queued' }, [
      event('run.preparing', { phase: 'checking-container-workspace' })
    ])
    expect(await screen.findByText('Checking the container…')).toBeVisible()
  })

  it.each([
    ['virtual-machine' as const, /may not use this machine/],
    ['container-workspace' as const, /may not use this machine/],
    ['container' as const, /Only administrators/],
    ['managed' as const, /Check your access to the app, the selected profile/]
  ])('explains denied access to a %s in the summary and in the events', async (targetKind, text) => {
    const failed = { ...machineRun, targetKind, status: 'failed' as const, failureCode: 'authorization_rejected' }
    show(failed, [event('run.failed', { code: 'authorization_rejected' })])
    expect(screen.getByText('Workflow access was denied')).toBeVisible()
    expect(screen.getByText(text)).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'Events' }))
    const log = within(await screen.findByRole('log'))
    fireEvent.click(await log.findByText('Workflow access was denied'))
    expect(log.getByText(text)).toBeVisible()
  })
})

describe('a run on a container', () => {
  const containerRun: AutomationRun = {
    ...run,
    targetKind: 'container',
    targetHostId: 'container-engine',
    targetDeviceId: 'db',
    targetContainerId: 'c1',
    targetProfileMode: null
  }
  const command = {
    stepId: 'backup',
    uses: 'container.exec',
    status: 'success' as const,
    startedAt: '2026-11-01T00:00:01Z',
    completedAt: '2026-11-01T00:00:02Z',
    error: null
  }
  const event = (sequence: number, type: AutomationRunEvent['type'], uses?: string): AutomationRunEvent =>
    previewRunEvent({
      id: `event-${sequence}`,
      runId: run.id,
      ownerUserId: 'owner',
      sequence,
      type,
      stepId: uses ? 'step' : null,
      message: 'Event',
      data: uses ? { uses } : {},
      createdAt: '2026-11-01T00:00:01Z'
    })
  const show = (shown: Partial<AutomationRun>, events: AutomationRunEvent[] = [], locale: 'en' | 'pl' = 'en') => {
    vi.mocked(getBff).mockResolvedValue({ events, hasMore: false })
    renderWithLocale(
      <AutomationRunTrace
        run={{ ...containerRun, ...shown }}
        refresh={vi.fn()}
        showTargetId
      />,
      locale
    )
  }
  const openSteps = async () => {
    fireEvent.click(screen.getByRole('tab', { name: 'Steps' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Show output of backup' }))
    return screen.findByRole('dialog', { name: 'Command output' })
  }

  it('names the container and its id', () => {
    show({ status: 'success' })
    expect(screen.getByText('Container')).toBeVisible()
    expect(screen.getByText('db')).toBeVisible()
    expect(screen.getByText('Container ID')).toBeVisible()
    expect(screen.getByText('c1')).toBeVisible()
    expect(screen.queryByText('Profile')).toBeNull()
  })

  it.each([
    { name: 'a command without a result', events: [event(1, 'step.started', 'container.exec')], shown: true },
    {
      name: 'a command that ended',
      events: [event(1, 'step.started', 'container.exec'), event(2, 'step.completed', 'container.exec')],
      shown: false
    },
    { name: 'another step', events: [event(1, 'step.started', 'machine.restart')], shown: false }
  ])('says that the command may go on when a canceled run left $name: $shown', async ({ events, shown }) => {
    show({ status: 'canceled' }, [...events, event(3, 'run.canceled')])
    await waitFor(() => expect(getBff).toHaveBeenCalled())
    const note = 'Rebroid stopped waiting. The command may still be running in the container.'
    const found = screen.findByText(note, undefined, { timeout: 200 })
    if (shown) expect(await found).toBeVisible()
    else await expect(found).rejects.toThrow()
  })

  it('shows what a failed command printed', async () => {
    show({
      status: 'failed',
      stepResults: [
        {
          ...command,
          status: 'failed',
          error: 'The command ended with exit code 3.',
          output: { exitCode: 3, stdout: 'dumping', stderr: 'disk full', outputTruncated: true, outputIsText: true }
        }
      ]
    })
    const dialog = within(await openSteps())
    expect(dialog.getByText('Exit code: 3')).toBeVisible()
    expect(dialog.getByRole('region', { name: 'Standard output text' })).toHaveTextContent('dumping')
    expect(dialog.getByRole('region', { name: 'Error output text' })).toHaveTextContent('disk full')
    expect(dialog.getByText('Older output was left out.')).toBeVisible()
  })

  it.each([
    [{ outputIsText: false }, 'The output is not text and is not shown.'],
    [{ outputIsText: true }, 'The command printed nothing.']
  ])('says why there is no output for %o', async (output, text) => {
    show({
      status: 'success',
      stepResults: [{ ...command, output: { exitCode: 0, stdout: '', stderr: '', outputTruncated: false, ...output } }]
    })
    const dialog = within(await openSteps())
    expect(dialog.getByText(text)).toBeVisible()
    expect(dialog.queryByRole('region')).toBeNull()
  })

  it.each([
    ['The command ended with exit code 3.', 'Polecenie zakończyło się kodem wyjścia 3.'],
    ['The container is not running.', 'Kontener nie działa.']
  ])('explains "%s" in the active language', (error, text) => {
    show({ status: 'failed', error }, [], 'pl')
    expect(screen.getByText(text)).toBeVisible()
  })
})

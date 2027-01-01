import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { previewRun, previewRunEvent } from '@/shared/testing/automation-preview'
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

  it.each([
    ['virtual-machine' as const, /is not allowed to use this machine/],
    ['container-workspace' as const, /is not allowed to use this machine/],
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

it('asks before it stops the clean-up, and shows what the run started and created', async () => {
  vi.resetAllMocks()
  vi.mocked(getBff).mockImplementation(() => new Promise(() => undefined))
  vi.mocked(sendBff).mockResolvedValue(undefined)
  const child = (id: string, targetDeviceId: string, status: 'success' | 'failed') => ({
    ...run,
    id,
    targetDeviceId,
    status,
    stepId: 'phones',
    automationName: 'Smoke test',
    error: status === 'failed' ? 'The text did not appear.' : null
  })
  render(
    <AutomationRunTrace
      run={{
        ...run,
        status: 'running',
        cleaningUp: true,
        children: [child('first', 'pixel', 'success'), child('second', 'galaxy', 'failed')],
        created: [
          {
            stepId: 'create',
            kind: 'virtual-machine',
            ref: { kind: 'virtual-machine', hostId: 'lab', uuid: 'copy', label: 'Copy 1' },
            state: 'left-behind'
          }
        ]
      }}
      refresh={vi.fn().mockResolvedValue(undefined)}
      showTargetId={false}
    />
  )
  expect(screen.getByText('1 of 2 succeeded')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Open run on galaxy' })).toHaveAttribute(
    'href',
    '/automations/workflows/workflow-1/runs/second'
  )
  expect(screen.getByRole('link', { name: 'Copy 1' })).toHaveAttribute('href', '/machines/vm/lab/copy')
  expect(screen.getByText('Left behind')).toBeVisible()

  fireEvent.click(screen.getByRole('button', { name: 'Stop now' }))
  expect(sendBff).not.toHaveBeenCalled()
  const question = within(await screen.findByRole('dialog', { name: 'Stop the clean-up?' }))
  fireEvent.click(question.getByRole('button', { name: 'Stop now' }))
  await waitFor(() => expect(sendBff).toHaveBeenCalledOnce())
})

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { runShortcutAction } from '@/server/shortcuts/actions'
import { actionOk } from '@/shared/actions/action-result'
import { ShortcutRow } from './shortcut-row'
import type { AutomationRunStatus } from '@/shared/contracts/automation'
import type { WorkflowShortcut } from '@/shared/contracts/workflow-shortcut'

const state = vi.hoisted((): { status: AutomationRunStatus; push: ReturnType<typeof vi.fn> } => ({
  status: 'queued',
  push: vi.fn()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: state.push }) }))
vi.mock('@/server/shortcuts/actions', () => ({ runShortcutAction: vi.fn() }))
vi.mock('@/shared/ui/automation/use-automation-run-events', () => ({
  useAutomationRunEvents: (run: { status: AutomationRunStatus }) => ({
    events: [],
    streamError: null,
    connected: false,
    status: run.status === 'queued' ? state.status : run.status
  })
}))
const shortcut: WorkflowShortcut = {
  id: 'shortcut',
  revision: 1,
  schemaVersion: 1,
  createdAt: '',
  updatedAt: '',
  targetName: 'Selgros',
  workflowName: 'Show card',
  name: 'Show card',
  automationId: 'workflow',
  presentation: 'open-viewer-on-success',
  target: {
    kind: 'managed',
    targetDeviceId: 'selgros',
    profile: { binding: 'current' },
    startPolicy: 'start-if-needed'
  }
}
const viewer = '/viewer/devices/selgros'
const row = (
  <ShortcutRow
    shortcut={shortcut}
    ownerId='me'
    onEdit={() => undefined}
  />
)

beforeEach(() => {
  state.status = 'queued'
  vi.resetAllMocks()
  sessionStorage.clear()
})

it('allows one activation, follows its terminal outcome and opens the viewer after success', async () => {
  const deferred = Promise.withResolvers<Awaited<ReturnType<typeof runShortcutAction>>>()
  vi.mocked(runShortcutAction).mockReturnValue(deferred.promise)
  const { rerender } = render(row)
  const button = screen.getByRole('button', { name: /Run Show card/ })
  fireEvent.click(button)
  fireEvent.click(button)
  expect(runShortcutAction).toHaveBeenCalledTimes(1)
  await act(async () => {
    deferred.resolve(actionOk({ runId: 'run', viewerHref: viewer }))
    await deferred.promise
  })
  expect(button).toBeDisabled()
  expect(state.push).not.toHaveBeenCalled()
  expect(screen.getByRole('link', { name: 'View run' })).toHaveAttribute('href', '/apps/selgros?view=workflows&run=run')
  state.status = 'success'
  rerender(
    <ShortcutRow
      shortcut={shortcut}
      ownerId='me'
      onEdit={() => undefined}
    />
  )
  expect(state.push).toHaveBeenCalledExactlyOnceWith(viewer)
})

it.each(['silent', 'other interaction', 'failure'])('keeps the user on the current page for %s', async reason => {
  const selected = {
    ...shortcut,
    presentation: reason === 'silent' ? ('stay-here' as const) : ('open-viewer-on-success' as const)
  }
  vi.mocked(runShortcutAction).mockResolvedValue(
    actionOk({ runId: 'run', viewerHref: reason === 'silent' ? null : viewer })
  )
  const draw = () => (
    <ShortcutRow
      shortcut={selected}
      ownerId='me'
      onEdit={() => undefined}
    />
  )
  const { rerender } = render(draw())
  fireEvent.click(screen.getByRole('button', { name: /Run Show card/ }))
  await screen.findByRole('link', { name: 'View run' })
  if (reason === 'other interaction') fireEvent.pointerDown(document.body)
  state.status = reason === 'failure' ? 'failed' : 'success'
  rerender(draw())
  expect(state.push).not.toHaveBeenCalled()
  expect(screen.queryByRole('link', { name: 'Open viewer' })?.getAttribute('href')).toBe(
    reason === 'other interaction' ? viewer : undefined
  )
})

it('reuses the invocation key when a launch response is lost, including after reload', async () => {
  vi.mocked(runShortcutAction)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(actionOk({ runId: 'run', viewerHref: null }))
  const { unmount } = render(row)
  fireEvent.click(screen.getByRole('button', { name: /Run Show card/ }))
  await screen.findByRole('alert')
  unmount()
  render(row)
  fireEvent.click(screen.getByRole('button', { name: /Run Show card/ }))
  await waitFor(() => expect(runShortcutAction).toHaveBeenCalledTimes(2))
  expect(vi.mocked(runShortcutAction).mock.calls[1]).toEqual(vi.mocked(runShortcutAction).mock.calls[0])
})

it('uses the single accepted run as a fallback when its event connection is unavailable', async () => {
  vi.useFakeTimers()
  try {
    vi.mocked(getBff).mockResolvedValue({ id: 'run', status: 'success' })
    vi.mocked(runShortcutAction).mockResolvedValue(actionOk({ runId: 'run', viewerHref: viewer }))
    render(row)
    fireEvent.click(screen.getByRole('button', { name: /Run Show card/ }))
    await act(() => vi.advanceTimersByTimeAsync(0))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(getBff).toHaveBeenCalledExactlyOnceWith(
      '/api/bff/devices/selgros/workflow-runs/run',
      expect.any(AbortSignal)
    )
    expect(state.push).toHaveBeenCalledExactlyOnceWith(viewer)
  } finally {
    vi.useRealTimers()
  }
})

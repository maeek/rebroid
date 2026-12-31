import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { runShortcutAction } from '@/server/shortcuts/actions'
import { actionOk } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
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
const viewer = pagePath('/viewer/devices/[id]', { id: 'selgros' })
const actions = { onEdit: vi.fn(), onRemove: vi.fn(), onToggle: vi.fn(), selected: false, selecting: false }
const row = (
  <ShortcutRow
    shortcut={shortcut}
    ownerId='me'
    {...actions}
  />
)

beforeEach(() => {
  state.status = 'queued'
  vi.resetAllMocks()
  sessionStorage.clear()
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

it('asks for missing secrets at launch, accepts one-run overrides and keeps secrets out of browser storage', async () => {
  vi.mocked(runShortcutAction)
    .mockResolvedValueOnce(
      actionOk({
        review: {
          workflow: {
            id: 'workflow',
            name: 'Show card',
            machineInputs: [{ key: 'machine', type: 'android' }],
            inputRevision: 1,
            inputs: [
              { key: 'city', type: 'text', default: 'Paris' },
              { key: 'token', type: 'secret', required: true }
            ]
          },
          values: { city: 'Denver' }
        }
      })
    )
    .mockResolvedValueOnce(actionOk({ runId: 'run', viewerHref: null }))
  render(row)
  fireEvent.click(screen.getByRole('button', { name: /Run Show card/ }))
  const submit = await screen.findByRole('button', { name: 'Run workflow' })
  expect(submit).toBeDisabled()
  expect(screen.getByLabelText('city')).toHaveValue('Denver')
  const secret = screen.getByLabelText(/token/)
  expect(secret).toHaveAttribute('type', 'password')
  fireEvent.change(secret, { target: { value: 'runtime-only' } })
  fireEvent.click(submit)
  await screen.findByRole('link', { name: 'View run' })
  expect(vi.mocked(runShortcutAction).mock.calls[1]).toEqual([
    'shortcut',
    1,
    vi.mocked(runShortcutAction).mock.calls[0][2],
    { inputRevision: 1, values: { city: 'Denver', token: 'runtime-only' }, attachmentId: undefined }
  ])
  expect(JSON.stringify(sessionStorage)).not.toContain('runtime-only')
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

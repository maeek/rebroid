import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { completeViewerPointPick, getViewerPointHint } from '@/shared/model/viewer-point-hint'
import { WorkflowStepTrial } from './workflow-step-trial'
import type { AutomationCommand, AutomationRun } from '@/shared/contracts/automation'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-run-actions', () => ({
  cancelAutomationRunAction: vi.fn(),
  runAutomationStepAction: vi.fn()
}))

const tapCommand: AutomationCommand = {
  uses: 'screen.tap',
  label: 'Tap at a point',
  description: 'Taps a point given as fractions of the screen.',
  requiredPermissions: [],
  administratorOnly: false,
  needs: ['android'],
  inputSchema: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } },
  outputs: [],
  editor: { inputFieldOrder: ['x', 'y'], inputDefaults: {} }
} as unknown as AutomationCommand

const run = (status: AutomationRun['status']): AutomationRun =>
  ({
    id: 'run-1',
    automationId: 'ephemeral-step-1',
    ownerUserId: 'owner-1',
    targetDeviceId: 'device-1',
    status,
    startedAt: '2026-12-14T10:00:00.000Z',
    completedAt: status === 'running' ? null : '2026-12-14T10:00:00.300Z',
    error: null,
    stepResults:
      status === 'running'
        ? []
        : [
            {
              stepId: 'step',
              uses: 'screen.tap',
              status: 'success',
              startedAt: '2026-12-14T10:00:00.100Z',
              completedAt: '2026-12-14T10:00:00.200Z'
            }
          ]
  }) as unknown as AutomationRun

const renderTrial = (ready = true) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WorkflowStepTrial
        deviceId='device-1'
        external={false}
        ready={ready}
      />
    </QueryClientProvider>
  )

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
  vi.mocked(getBff).mockImplementation(async (url: string) => {
    if (url.startsWith('/api/bff/automations/step-commands')) return { ownerUserId: 'owner-1', commands: [tapCommand] }
    return run('success')
  })
})

describe('WorkflowStepTrial', () => {
  it('shows where a tap will land on the live screen and takes the point from a click there', async () => {
    renderTrial()
    await screen.findByRole('button', { name: 'Run step' })
    await waitFor(() => expect(getViewerPointHint()).toMatchObject({ deviceId: 'device-1', point: { x: 0.5, y: 0.5 } }))

    fireEvent.click(screen.getByRole('button', { name: 'Pick on screen' }))
    expect(getViewerPointHint()).toMatchObject({ picking: true })
    await act(async () => completeViewerPointPick('device-1', { x: 0.05, y: 0.05 }))

    await waitFor(() => expect(getViewerPointHint()).toMatchObject({ point: { x: 0.05, y: 0.05 }, picking: false }))
    expect(screen.getByLabelText('Across')).toHaveValue(5)
  })
})

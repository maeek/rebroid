import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import {
  cancelAutomationRunAction,
  runAutomationStepAction
} from '@/server/orchestrator/automations/automation-run-actions'
import { actionOk } from '@/shared/actions/action-result'
import { readPendingAutomationDraft } from '@/shared/model/automation-draft/pending-automation-draft'
import { completeViewerPointPick, getViewerPointHint } from '@/shared/model/viewer-point-hint'
import { renderWithLocale } from '@/test/i18n'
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
  it('offers a wait, and no other step that steers a workflow', async () => {
    const commands = ['flow.stop', 'flow.wait', 'flow.fail'].map(uses => ({ ...tapCommand, uses }))
    vi.mocked(getBff).mockResolvedValue({ ownerUserId: 'owner-1', commands })
    renderTrial()
    const step = screen.getByRole('combobox')
    await waitFor(() => expect(step).toBeEnabled())
    await act(async () => step.focus())
    fireEvent.keyDown(step, { key: 'ArrowDown' })
    expect((await screen.findAllByRole('option')).map(option => option.textContent)).toEqual([
      expect.stringContaining('Wait for a duration')
    ])
  })

  it('switches to a network range step and back', async () => {
    const commands = ['screen.tap', 'android.network.allowCidr'].map(uses => ({ ...tapCommand, uses }))
    vi.mocked(getBff).mockResolvedValue({ ownerUserId: 'owner-1', commands })
    renderTrial()
    expect(await screen.findByRole('spinbutton', { name: 'Across' })).toBeVisible()
    const step = screen.getByRole('combobox')
    for (const [name, role, field] of [
      [/^Allow IPv4 address or range/, 'textbox', 'IPv4 address or range'],
      [/^Tap relative position/, 'spinbutton', 'Across']
    ] as const) {
      await act(async () => step.focus())
      fireEvent.keyDown(step, { key: 'ArrowDown' })
      const option = await screen.findByRole('option', { name })
      fireEvent.pointerDown(option, { pointerType: 'mouse' })
      fireEvent.click(option)
      expect(await screen.findByRole(role, { name: field })).toBeVisible()
    }
  })

  it('runs one step on the device, shows how it went, and opens the kept steps as a new workflow', async () => {
    vi.mocked(runAutomationStepAction).mockResolvedValue(actionOk(run('running')))
    renderTrial()

    const runButton = await screen.findByRole('button', { name: 'Run step' })
    await waitFor(() => expect(runButton).toBeEnabled())
    fireEvent.click(runButton)

    expect(await screen.findByText('Passed')).toBeVisible()
    expect(runAutomationStepAction).toHaveBeenCalledWith({
      targetDeviceId: 'device-1',
      uses: 'screen.tap',
      with: { x: 0.5, y: 0.5 }
    })
    expect(getBff).toHaveBeenCalledWith('/api/bff/automations/step-runs/run-1')

    const grid = screen.getByRole('table')
    fireEvent.click(within(grid).getAllByRole('checkbox').at(-1)!)
    fireEvent.click(screen.getByRole('button', { name: 'Open as new workflow' }))
    expect(readPendingAutomationDraft('owner-1')?.yaml).toContain('uses: screen.tap')
    expect(push).toHaveBeenCalledWith('/automations/workflows/new?type=android')
  })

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

  it('runs a step on a virtual machine and stops it while it waits', async () => {
    const wait = { ...tapCommand, uses: 'machine.waitForState', needs: ['state'] }
    let status: AutomationRun['status'] = 'running'
    vi.mocked(getBff).mockImplementation(async (url: string) =>
      url.startsWith('/api/bff/automations/step-commands') ? { ownerUserId: 'owner-1', commands: [wait] } : run(status)
    )
    vi.mocked(runAutomationStepAction).mockResolvedValue(actionOk(run('running')))
    vi.mocked(cancelAutomationRunAction).mockImplementation(async () => {
      status = 'canceled'
      return actionOk(run('canceled'))
    })
    const target = { kind: 'virtual-machine', hostId: 'lab', uuid: 'web' } as const
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WorkflowStepTrial {...target} />
      </QueryClientProvider>
    )
    const step = screen.getByRole('combobox')
    await waitFor(() => expect(step).toBeEnabled())
    await act(async () => step.focus())
    fireEvent.keyDown(step, { key: 'ArrowDown' })
    fireEvent.click(await screen.findByRole('option'))
    fireEvent.click(screen.getByRole('button', { name: 'Run step' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Stop/ })).toBeNull(), { timeout: 4000 })
    expect(getBff).toHaveBeenCalledWith('/api/bff/automations/step-commands?on=virtual-machine', expect.anything())
    expect(vi.mocked(runAutomationStepAction).mock.lastCall?.[0]).toMatchObject({ target, uses: wait.uses })
    expect(cancelAutomationRunAction).toHaveBeenCalledWith('run-1')
    expect(screen.queryByRole('button', { name: 'Pick on screen' })).toBeNull()
  })

  it('starts with a click on a virtual machine, and says what the steps do there', async () => {
    const commands = [
      { ...tapCommand, on: { 'virtual-machine': { description: 'Clicks at a point.' } } },
      { ...tapCommand, uses: 'mouse.click', needs: ['pointer', 'desktop-input'] }
    ]
    vi.mocked(getBff).mockResolvedValue({ ownerUserId: 'owner-1', commands })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WorkflowStepTrial
          kind='virtual-machine'
          hostId='lab'
          uuid='web'
        />
      </QueryClientProvider>
    )
    expect(await screen.findByRole('combobox', { name: 'Clicks' })).toBeInTheDocument()
    fireEvent.keyDown(screen.getAllByRole('combobox')[0], { key: 'ArrowDown' })
    expect(await screen.findByText(/^Clicks the left mouse button/)).toBeInTheDocument()
  })

  it('asks to start a stopped device before trying steps', async () => {
    renderTrial(false)
    expect(await screen.findByText('Start the device to try steps')).toBeVisible()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Run step' })).toBeDisabled())
  })

  it('reports the tried step and its time in the active language', async () => {
    vi.mocked(runAutomationStepAction).mockResolvedValue(actionOk(run('running')))
    vi.mocked(getBff).mockImplementation(async (url: string) => {
      if (url.startsWith('/api/bff/automations/step-commands'))
        return { ownerUserId: 'owner-1', commands: [tapCommand] }
      return {
        ...run('success'),
        stepResults: [{ ...run('success').stepResults[0], completedAt: '2026-12-14T10:00:01.600Z' }]
      }
    })
    renderWithLocale(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WorkflowStepTrial
          deviceId='device-1'
          external={false}
          ready
        />
      </QueryClientProvider>,
      'pl'
    )

    const runButton = await screen.findByRole('button', { name: 'Uruchom krok' })
    await waitFor(() => expect(runButton).toBeEnabled())
    fireEvent.click(runButton)

    expect(await screen.findByText('Zaliczony')).toBeVisible()
    expect(screen.getByText('1,5 s')).toBeVisible()
  })
})

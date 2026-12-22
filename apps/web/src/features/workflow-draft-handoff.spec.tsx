import { useState, type ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AutomationEditorPage } from '@/features/automations/automations-page/editor/automation-editor-page'
import { buildYaml, definitionToForm } from '@/features/automations/automations-page/editor/builder-utils'
import { sendBff } from '@/lib/http/bff'
import { readPendingAutomationDraft } from '@/shared/model/automation-draft/pending-automation-draft'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { ChatTurnSaveWorkflowAction } from './applications/viewer/tools/runtime-tools-panel/ai-agent/ai-agent-chat-turn-save-action'
import { useAiAgentWorkflowDraft } from './applications/viewer/tools/runtime-tools-panel/ai-agent/use-ai-agent-workflow-draft'
import type { ChatTurn } from './applications/viewer/tools/runtime-tools-panel/ai-agent/ai-agent-chat-utils'
import type { AutomationAiModelCatalogProvider } from '@/shared/contracts/ai-provider'
import type { AutomationValidation } from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/automations/workflows/new',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-management-actions', () => ({}))
vi.mock('@/features/automations/automations-page/editor/automation-yaml-editor-section', () => ({
  AutomationYamlEditorSection: ({
    yaml,
    pending,
    error,
    onRetryValidation
  }: {
    yaml: string
    pending?: boolean
    error?: string | null
    onRetryValidation?: () => void
  }) => (
    <>
      <textarea
        aria-label='Workflow YAML'
        value={yaml}
        readOnly
      />
      {pending ? <p role='status'>Checking workflow YAML…</p> : null}
      {error ? <p role='alert'>{error}</p> : null}
      {error && onRetryValidation ? <button onClick={onRetryValidation}>Retry validation</button> : null}
    </>
  )
}))

const turn = {
  id: 'turn-1',
  prompt: 'Open Settings',
  status: 'success',
  run: {
    id: 'run-1',
    automationId: 'automation-1',
    automationTriggerId: null,
    ownerUserId: 'owner-1',
    targetDeviceId: 'app-1',
    targetKind: 'managed',
    targetProfileMode: null,
    targetProfileName: null,
    trigger: 'manual',
    status: 'success',
    startedAt: null,
    completedAt: null,
    stepResults: [],
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  events: [
    {
      id: 'event-1',
      runId: 'run-1',
      ownerUserId: 'owner-1',
      sequence: 1,
      type: 'ai.user.message',
      stepId: null,
      parentStepId: null,
      message: 'Open Settings',
      data: { clientMessageId: 'turn-1' },
      createdAt: '2026-01-01T00:00:00.000Z'
    },
    {
      id: 'event-2',
      runId: 'run-1',
      ownerUserId: 'owner-1',
      sequence: 2,
      type: 'ai.message.completed',
      stepId: null,
      parentStepId: null,
      message: 'Settings is open.',
      data: { completed: true },
      createdAt: '2026-01-01T00:00:01.000Z'
    }
  ]
} satisfies ChatTurn

describe('ChatTurnSaveWorkflowAction', () => {
  it('does not offer workflow drafting for a blocked AI task', () => {
    render(
      <ChatTurnSaveWorkflowAction
        turn={{
          ...turn,
          events: turn.events.map(event =>
            event.type === 'ai.message.completed' ? { ...event, data: { completed: false } } : event
          )
        }}
      />
    )
    expect(screen.queryByRole('button', { name: 'Draft workflow' })).toBeNull()
  })

  it('copies the final response and keeps workflow drafting available', async () => {
    const writeText = vi.fn<(value: string) => Promise<void>>(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const onSaveWorkflow = vi.fn()
    render(
      <ChatTurnSaveWorkflowAction
        turn={turn}
        onSaveWorkflow={onSaveWorkflow}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Settings is open.'))
    expect(await screen.findByRole('button', { name: 'Copied' })).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Draft workflow' }))
    expect(onSaveWorkflow).toHaveBeenCalledWith(turn)
  })

  it('opens a completed run’s draft in the workflow editor immediately and keeps it through a retry', async () => {
    const definition: AutomationDefinition = {
      apiVersion: 'rebroid.io/automation/v3',
      kind: 'Workflow',
      metadata: { name: 'Open Android Settings' },
      spec: {
        inputs: [{ key: 'machine', type: 'android', required: true }],
        steps: [{ id: 'settings', uses: 'debug.log', with: { message: 'Settings is open.' } }]
      }
    }
    const yaml = buildYaml(definitionToForm(definition))
    const provider: AutomationAiModelCatalogProvider = {
      id: 'provider-1',
      label: 'Test provider',
      kind: 'ollama',
      models: [{ id: 'model-1', label: 'Test model', roles: ['planner'], settings: {}, enabled: true, defaultFor: [] }]
    }
    const draftWorkflowFromRun = vi.fn().mockResolvedValue({ yaml, definition })
    const validation = Promise.withResolvers<AutomationValidation>()
    vi.mocked(sendBff)
      .mockReturnValueOnce(validation.promise)
      .mockResolvedValueOnce({ valid: true, errors: [], definition, yaml })

    function DraftHandoff() {
      const [open, setOpen] = useState(false)
      const { saveTurnAsWorkflow } = useAiAgentWorkflowDraft({
        draftWorkflowFromRun,
        openWorkflowDraft: () => setOpen(true),
        selectedProvider: provider,
        selectedModel: provider.models[0],
        selectedVisionProvider: undefined,
        selectedVisionModel: undefined
      })
      return open ? (
        <AutomationEditorPage
          draftOwnerUserId='owner-1'
          initialCommands={[]}
          machineTypes={['android']}
          canUseAi={false}
          canManageAi={false}
        />
      ) : (
        <ChatTurnSaveWorkflowAction
          turn={turn}
          onSaveWorkflow={draftTurn => void saveTurnAsWorkflow(draftTurn)}
        />
      )
    }

    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientWrapper>
        <FeatureFlagsProvider manifest={null}>{children}</FeatureFlagsProvider>
      </QueryClientWrapper>
    )
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    }))
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    )
    try {
      const view = render(<DraftHandoff />, { wrapper })
      fireEvent.click(screen.getByRole('button', { name: 'Draft workflow' }))
      expect(await screen.findByRole('textbox', { name: 'Workflow YAML' })).toHaveValue(yaml)
      expect(screen.getByText('Checking workflow YAML…')).toBeVisible()
      expect(readPendingAutomationDraft('another-owner')).toBeNull()
      validation.reject(new Error('Validation unavailable.'))
      expect(await screen.findByText('Validation unavailable.')).toBeVisible()
      expect(readPendingAutomationDraft('owner-1')?.yaml).toBe(yaml)
      fireEvent.click(screen.getByRole('button', { name: 'Retry validation' }))
      expect(await screen.findByRole('heading', { name: 'Open Android Settings' })).toBeVisible()
      expect(screen.getByRole('textbox', { name: 'Workflow YAML' })).toHaveValue(yaml)
      expect(readPendingAutomationDraft('owner-1')).toBeNull()
      expect(draftWorkflowFromRun).toHaveBeenCalledExactlyOnceWith({
        runId: 'run-1',
        providerId: 'provider-1',
        modelId: 'model-1'
      })
      expect(sendBff).toHaveBeenCalledTimes(2)
      expect(sendBff).toHaveBeenLastCalledWith('/api/bff/automations/validate-yaml', { yaml })

      view.unmount()
      render(
        <AutomationEditorPage
          draftOwnerUserId='owner-1'
          initialCommands={[]}
          machineTypes={['android']}
          canUseAi={false}
          canManageAi={false}
        />,
        { wrapper }
      )
      expect(screen.getByRole('heading', { name: 'New workflow' })).toBeVisible()
      expect(screen.queryByRole('textbox', { name: 'Workflow YAML' })).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

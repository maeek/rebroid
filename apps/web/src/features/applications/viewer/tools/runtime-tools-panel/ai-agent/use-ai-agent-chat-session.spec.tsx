import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import * as actions from '@/server/orchestrator/automations/automation-run-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { previewRun, previewRunEvent } from '@/shared/testing/automation-preview'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { useAiAgentChatSession } from './use-ai-agent-chat-session'
import * as modelSettings from './use-ai-agent-model-settings'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { AutomationRunEvent } from '@/shared/contracts/automation'

vi.mock('@/server/orchestrator/automations/automation-run-actions', () => ({
  cancelAutomationRunAction: vi.fn(),
  clearAdHocAiAutomationRunsAction: vi.fn(),
  listAdHocAiAutomationRunHistoryAction: vi.fn(),
  runAdHocAiAutomationAction: vi.fn()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

vi.mock('./use-ai-agent-model-settings', () => ({
  useAiAgentModelSettings: vi.fn()
}))

const app = {
  id: 'app_1',
  running: true,
  profileMode: 'temporary',
  profileName: null
} as AppDefinition

const run = previewRun({
  id: 'run_1',
  automationId: 'automation_1',
  ownerUserId: 'user_1',
  targetDeviceId: 'app_1',
  targetProfileMode: 'temporary',
  status: 'success'
})

const userEvent = previewRunEvent({
  id: 'event_1',
  runId: 'run_1',
  ownerUserId: 'user_1',
  type: 'ai.user.message',
  message: 'Find Downloads',
  data: { clientMessageId: 'turn_1' }
})
const eventPage = (events: AutomationRunEvent[]) => ({ events, nextAfter: null })

describe('useAiAgentChatSession', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(actions.listAdHocAiAutomationRunHistoryAction).mockResolvedValue(actionOk([{ run, events: [userEvent] }]))
    vi.mocked(getBff).mockResolvedValue(eventPage([]))
    vi.mocked(modelSettings.useAiAgentModelSettings).mockReturnValue({
      adHocTimeoutMinutes: 5,
      adHocTimeoutMs: 300_000,
      catalog: [],
      health: null,
      isCheckingHealth: false,
      isLoadingCatalog: false,
      modelIsValid: true,
      primaryCatalog: [],
      recheckHealth: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
      selectedModel: {
        id: 'model_1',
        label: 'Model',
        roles: ['planner'],
        enabled: true,
        defaultFor: ['planner'],
        settings: {}
      },
      selectedProvider: { id: 'provider_1', label: 'Provider', kind: 'ollama', models: [] },
      selectedVisionModel: undefined,
      selectedVisionProvider: undefined,
      selectionMessage: null,
      selectPrimaryModel: vi.fn(),
      setVisionModelId: vi.fn(),
      setVisionProviderId: vi.fn(),
      setTimeoutMinutesInput: vi.fn(),
      timeoutMinutesInput: '5',
      visionCatalog: []
    })
  })

  it('restores a failed prompt without reporting acceptance', async () => {
    vi.mocked(actions.runAdHocAiAutomationAction).mockResolvedValue(
      actionError({ message: 'The device is busy.', code: 'conflict' })
    )
    const { result } = renderHook(() => useAiAgentChatSession({ app }), { wrapper: QueryClientWrapper })
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false))
    act(() => result.current.setPrompt('Open settings'))
    await act(() => result.current.submit())
    expect(result.current.prompt).toBe('Open settings')
    expect(result.current.submissionFeedback).toBeNull()
    expect(result.current.turns.at(-1)).toMatchObject({ status: 'failed', error: 'The device is busy.' })
  })

  it('keeps newer prompts behind prompts already queued', async () => {
    const startRun = vi.mocked(actions.runAdHocAiAutomationAction)
    startRun.mockClear()
    startRun
      .mockResolvedValueOnce(actionOk({ ...run, id: 'next-run' }))
      .mockResolvedValueOnce(actionOk({ ...run, id: 'queued-run' }))
    const { result } = renderHook(() => useAiAgentChatSession({ app }), { wrapper: QueryClientWrapper })
    await waitFor(() => expect(result.current.turns).toHaveLength(1))

    await act(async () => {
      const first = result.current.submitPrompt('Open settings')
      await result.current.submitPrompt('Find display settings')
      await first
    })
    expect(result.current.activeTurn).toBeNull()

    await act(async () => {
      await result.current.submitPrompt('Find brightness')
    })
    expect(startRun).toHaveBeenCalledTimes(1)
    expect(result.current.queuedTurn?.prompt).toBe('Find display settings')

    await act(async () => {
      await result.current.runQueuedTurn()
    })
    expect(startRun).toHaveBeenLastCalledWith(expect.objectContaining({ prompt: 'Find display settings' }))
    expect(result.current.queuedTurn?.prompt).toBe('Find brightness')
  })

  it('keeps stopped-device prompt drafts from starting a run', async () => {
    const { result } = renderHook(() => useAiAgentChatSession({ app: { ...app, running: false } }), {
      wrapper: QueryClientWrapper
    })
    await waitFor(() => expect(result.current.turns).toHaveLength(1))

    act(() => {
      result.current.setPrompt('Open settings')
    })

    expect(result.current.canSubmit).toBe(false)
    await act(async () => {
      await result.current.submitPrompt('Open settings')
    })
    expect(actions.runAdHocAiAutomationAction).not.toHaveBeenCalled()
  })
})

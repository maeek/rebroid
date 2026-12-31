import { createRef } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AiAgentToolsSection } from './ai-agent-tools-section'
import { useAiAgentChatSession } from './use-ai-agent-chat-session'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

vi.mock('./use-ai-agent-chat-session', () => ({
  useAiAgentChatSession: vi.fn()
}))

const app: AppDefinition = {
  id: 'app_1',
  name: 'Scooby doo',
  icon: null,
  running: true,
  status: 'running',
  lifecycleStage: 'ready',
  statusMessage: null,
  statusDetail: null,
  ownerUserId: 'user_1',
  containerImage: 'redroid:13',
  containerName: 'rebroid-app-1',
  containerId: 'container_1',
  networkName: 'rebroid',
  volumeName: 'rebroid-app-1',
  profileName: null,
  memoryLimitMb: null,
  cpuLimitCpus: null,
  containerArgs: null,
  recreateContainerOnNextStart: false,
  networkPolicyEnabled: false,
  networkPolicyAllowCidrs: [],
  networkPolicyAllowInternet: false,
  networkPolicyResult: null,
  networkPolicyAppliedAt: null,
  egressRoute: null,
  apkOriginalName: null,
  apkPackageName: null,
  uploadedApkId: null,
  scrcpyTransport: 'webrtc',
  adbPort: 5555,
  inactivityTimeoutSeconds: 300,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  imagePullProgress: null,
  failure: null,
  profileMode: 'temporary',
  savedProfiles: []
}

type ChatSession = ReturnType<typeof useAiAgentChatSession>

const chatSession = ({
  modelSettings,
  ...patch
}: Partial<Omit<ChatSession, 'modelSettings'>> & {
  modelSettings?: Partial<ChatSession['modelSettings']>
} = {}): ChatSession => ({
  modelSettings: {
    adHocTimeoutMinutes: 5,
    adHocTimeoutMs: 300_000,
    catalog: [],
    health: null,
    isCheckingHealth: false,
    primaryCatalog: [],
    recheckHealth: () => Promise.resolve(true),
    selectedModel: undefined,
    selectedProvider: undefined,
    selectedVisionModel: undefined,
    selectedVisionProvider: undefined,
    selectionMessage: null,
    selectPrimaryModel: vi.fn(),
    setTimeoutMinutesInput: vi.fn(),
    setVisionModelId: vi.fn(),
    setVisionProviderId: vi.fn(),
    timeoutMinutesInput: '5',
    visionCatalog: [],
    isLoadingCatalog: false,
    ...modelSettings
  },
  activeTurn: null,
  canSubmit: false,
  canRunQueuedTurn: false,
  cancelRun: () => Promise.resolve(undefined),
  clearConversation: () => Promise.resolve(undefined),
  error: null,
  historyLoadFailed: false,
  retryHistory: vi.fn(),
  isCanceling: false,
  isClearing: false,
  isLoadingHistory: false,
  isAtBottom: true,
  scrollToLatest: vi.fn(),
  onTranscriptScroll: vi.fn(),
  prompt: '',
  queuedTurn: undefined,
  runQueuedTurn: () => Promise.resolve(undefined),
  setPrompt: vi.fn(),
  showCancelRun: undefined,
  submissionFeedback: null,
  submit: () => Promise.resolve(undefined),
  submitPrompt: () => Promise.resolve(undefined),
  transcriptRef: createRef<HTMLDivElement>(),
  turns: [],
  ...patch
})

describe('AiAgentToolsSection', () => {
  it('explains both prerequisites in the draft and keeps sending disabled while stopped', () => {
    vi.mocked(useAiAgentChatSession).mockReturnValue(
      chatSession({
        canSubmit: true,
        prompt: 'Open settings'
      })
    )

    render(<AiAgentToolsSection app={{ ...app, running: false, status: 'stopped' }} />)

    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(
      'Sending requires a ready device and an enabled AI model.'
    )
    expect(screen.getByRole('textbox').hasAttribute('disabled')).toBe(false)
    expect(screen.getByRole('button', { name: 'Send message' }).hasAttribute('disabled')).toBe(true)
    expect(screen.queryByRole('button', { name: /^Agent settings/ })).toBeNull()
  })

  it('does not submit a stopped device draft using Enter', () => {
    const submit = vi.fn()
    vi.mocked(useAiAgentChatSession).mockReturnValue(chatSession({ canSubmit: true, submit }))
    render(<AiAgentToolsSection app={{ ...app, running: false }} />)
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message the device agent' }), { key: 'Enter' })
    expect(submit).not.toHaveBeenCalled()
  })

  it('exports visible conversation turns as debug json', async () => {
    const createObjectURL = vi.fn((_object: Blob | MediaSource) => 'blob:debug-export')
    const revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
    vi.mocked(useAiAgentChatSession).mockReturnValue(
      chatSession({
        modelSettings: {
          selectedProvider: { id: 'provider_1', label: 'Provider', kind: 'ollama', models: [] },
          selectedModel: {
            id: 'model_1',
            label: 'Model',
            roles: ['planner'],
            enabled: true,
            defaultFor: ['planner'],
            settings: {}
          }
        },
        turns: [
          {
            id: 'turn_1',
            prompt: 'Turn on dark mode',
            status: 'success',
            run: null,
            events: []
          }
        ]
      })
    )

    render(<AiAgentToolsSection app={app} />)

    fireEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /export/i }))

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const exportedObject = createObjectURL.mock.calls[0]?.[0]
    expect(exportedObject).toBeInstanceOf(Blob)
    const blob = exportedObject as Blob
    const payload = JSON.parse(await readBlobText(blob)) as { app: { id: string }; turns: Array<{ prompt: string }> }
    expect(payload.app.id).toBe(app.id)
    expect(payload.turns[0]?.prompt).toBe('Turn on dark mode')
    expect(click).toHaveBeenCalledTimes(1)
    // Revoking it right after the click can cancel the download.
    expect(revokeObjectURL).not.toHaveBeenCalled()
    click.mockRestore()
  })
})

const readBlobText = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
        return
      }
      reject(new Error('Expected blob text result.'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('Could not read blob.'))
    reader.readAsText(blob)
  })

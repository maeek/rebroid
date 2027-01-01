'use client'

import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  AUTOMATION_DRAFT_WORKFLOW_MAX_LENGTH,
  type AutomationYamlDraft,
  type AutomationYamlDraftStreamEvent
} from '@rebroid/core/automation/yaml-draft'
import { useTranslations } from 'next-intl'
import { readBffFailure } from '@/lib/http/bff'
import { readAutomationDraftStream } from '@/shared/model/automation-draft/read-automation-draft-stream'
import { definitionToForm } from './builder-utils'
import { useAiDraftModelSelection } from './use-ai-draft-model-selection'
import type { EditorSnapshot } from './use-automation-editor-history'
import type { DraftAutomationYamlInput } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

export type AiDraftStatus = 'idle' | 'running' | 'needs-input' | 'completed' | 'failed'

export interface AiDraftLogItem {
  id: string
  type: AutomationYamlDraftStreamEvent['type'] | 'draft.canceled'
  message: string
}

const eventId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`

const responseErrorMessage = async (response: Response, fallback: string) =>
  (await readBffFailure(response, response.statusText || fallback)).message

export const useAutomationAiDraft = ({
  commitEditorChange,
  setBusy,
  canUseAi,
  machineType,
  currentYaml,
  workflowId
}: {
  commitEditorChange: (update: () => EditorSnapshot) => void
  setBusy: Dispatch<SetStateAction<boolean>>
  canUseAi: boolean
  /** What the edited workflow runs on. Without a machine the model decides whether it needs one. */
  machineType: WorkflowMachineType | null
  /** The open workflow, which the request can be about. Null while its steps cannot be written down. */
  currentYaml: string | null
  workflowId: string | null
}) => {
  const t = useTranslations('automationEditor.aiDraft')
  const [aiDraftOpen, setAiDraftOpenState] = useState(false)
  const [aiDraftPrompt, setAiDraftPrompt] = useState('')
  const [aiDraftStatus, setAiDraftStatus] = useState<AiDraftStatus>('idle')
  const [aiDraftLog, setAiDraftLog] = useState<AiDraftLogItem[]>([])
  const [aiDraftResult, setAiDraftResult] = useState<AutomationYamlDraft | null>(null)
  const [aiDraftError, setAiDraftError] = useState<string | null>(null)
  const [aiDraftClarificationQuestion, setAiDraftClarificationQuestion] = useState<string | null>(null)
  const [aiDraftClarificationAnswer, setAiDraftClarificationAnswer] = useState('')
  const [clarifications, setClarifications] = useState<Array<{ question: string; answer: string }>>([])
  const abortRef = useRef<AbortController | null>(null)
  const {
    canDraftFromPrompt,
    catalog: aiModelCatalog,
    catalogStatus,
    model: selectedAiDraftModel,
    provider: selectedAiDraftProvider,
    selectModel
  } = useAiDraftModelSelection(canUseAi)

  const appendLog = (type: AiDraftLogItem['type'], message: string) => {
    if (!message.trim()) return
    setAiDraftLog(current => [...current, { id: eventId(), type, message }].slice(-18))
  }

  const cancelDraft = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setBusy(false)
    setAiDraftStatus('idle')
    appendLog('draft.canceled', t('canceled'))
  }

  const resetDraftState = () => {
    setAiDraftStatus('idle')
    setAiDraftError(null)
    setAiDraftLog([])
    setAiDraftResult(null)
    setAiDraftClarificationQuestion(null)
    setAiDraftClarificationAnswer('')
    setClarifications([])
  }

  const setAiDraftOpen = (open: boolean) => {
    if (!open && abortRef.current) cancelDraft()
    if (open) resetDraftState()
    setAiDraftOpenState(open)
  }

  const consumeDraftStream = async (input: DraftAutomationYamlInput, signal: AbortSignal) => {
    const response = await fetch('/api/automations/draft-yaml/stream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      signal
    })
    if (!response.ok) throw new Error(await responseErrorMessage(response, t('requestFailed')))
    const outcome = await readAutomationDraftStream(response.body, {
      signal,
      onEvent: event => appendLog(event.type, event.message)
    })
    signal.throwIfAborted()
    if (outcome.type === 'draft.failed') throw new Error(outcome.message)
    if (outcome.type === 'draft.clarification.requested') {
      setAiDraftClarificationQuestion(outcome.question)
      setAiDraftStatus('needs-input')
      return
    }
    setAiDraftResult(outcome.draft)
    setAiDraftStatus('completed')
  }

  const draftFromPrompt = async (nextClarifications = clarifications) => {
    const prompt = aiDraftPrompt.trim()
    if (!prompt || !selectedAiDraftProvider || !selectedAiDraftModel) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setAiDraftStatus('running')
    setAiDraftError(null)
    setAiDraftResult(null)
    setAiDraftClarificationQuestion(null)
    setAiDraftClarificationAnswer('')
    setAiDraftLog([])
    try {
      await consumeDraftStream(
        {
          prompt,
          machineType,
          ...(currentYaml && currentYaml.length <= AUTOMATION_DRAFT_WORKFLOW_MAX_LENGTH && { currentYaml }),
          providerId: selectedAiDraftProvider.id,
          modelId: selectedAiDraftModel.id,
          clarifications: nextClarifications
        },
        controller.signal
      )
    } catch (error) {
      if (controller.signal.aborted) return
      setAiDraftStatus('failed')
      setAiDraftError(error instanceof Error ? error.message : t('generationFailed'))
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setBusy(false)
      }
    }
  }

  const submitClarification = async () => {
    if (!aiDraftClarificationQuestion) return
    const answer = aiDraftClarificationAnswer.trim()
    if (!answer) return
    const nextClarifications = [...clarifications, { question: aiDraftClarificationQuestion, answer }]
    setClarifications(nextClarifications)
    await draftFromPrompt(nextClarifications)
  }

  const applyDraft = () => {
    if (!aiDraftResult) return
    const nextForm = definitionToForm(aiDraftResult.definition, workflowId)
    commitEditorChange(() => ({
      form: nextForm,
      // A field that is still empty is filled in on the canvas. The text editor would only refuse it.
      yamlOpen: !aiDraftResult.incomplete,
      yamlDraft: aiDraftResult.yaml
    }))
    setAiDraftOpenState(false)
    setAiDraftPrompt('')
    resetDraftState()
  }

  return {
    aiDraftClarificationAnswer,
    aiDraftClarificationQuestion,
    aiDraftLog,
    aiDraftError,
    aiDraftOpen,
    aiDraftPrompt,
    aiDraftResult,
    aiDraftStatus,
    aiModelCatalog,
    applyDraft,
    canDraftFromPrompt,
    catalogStatus,
    cancelDraft,
    draftFromPrompt,
    selectedAiDraftModel,
    selectedAiDraftProvider,
    setAiDraftClarificationAnswer,
    selectAiDraftModel: (providerId: string, modelId: string) => {
      if (providerId !== selectedAiDraftProvider?.id || modelId !== selectedAiDraftModel?.id) resetDraftState()
      selectModel(providerId, modelId)
    },
    setAiDraftOpen,
    setAiDraftPrompt: (prompt: string) => {
      if (aiDraftStatus !== 'idle') resetDraftState()
      setAiDraftPrompt(prompt)
    },
    submitClarification
  }
}

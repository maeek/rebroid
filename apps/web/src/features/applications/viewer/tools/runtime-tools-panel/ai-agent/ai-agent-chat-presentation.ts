import { formatDuration } from '@/lib/format-duration'
import { finalAiRunEvent } from '@/shared/model/ad-hoc-ai-run-events'
import { chatTurnStatusIsWorking } from './ai-agent-chat-turn-model'
import type { ChatTurn, ChatTurnStatus } from './ai-agent-chat-utils'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'
import type { AutomationRunEvent } from '@/shared/contracts/automation'

type AgentPlanStepStatus = 'pending' | 'active' | 'completed'

export interface AgentPlanStep {
  id: string
  label: string
  evidence: string | null
  status: AgentPlanStepStatus
}

const structuredPlanLine = /^\s*-\s*\[(pending|completed)\]\s+([^:]+):\s+(.+?)(?:\s+\(evidence:\s*(.+)\))?\s*$/i
const markdownPlanLine = /^\s*(?:[-*]|\d+[.)])\s+(?:\*\*)?([^:*]+)(?:\*\*)?:?\s*(.+)?$/

const latestPlanEvent = (events: AutomationRunEvent[]) =>
  [...events].reverse().find(event => event.type === 'ai.plan.proposed' || event.type === 'ai.plan.updated') ?? null

export const parseAgentPlan = (
  message: string,
  status: ChatTurnStatus | 'blocked' | 'completed',
  continueLabel: string
): AgentPlanStep[] => {
  const steps = message.split(/\r?\n/).flatMap((line, index) => {
    const structured = line.match(structuredPlanLine)
    if (structured) {
      return [
        {
          id: structured[2]?.trim() || `step-${index + 1}`,
          label: structured[3]?.trim() || continueLabel,
          evidence: structured[4]?.trim() || null,
          status: structured[1]?.toLowerCase() === 'completed' ? ('completed' as const) : ('pending' as const)
        }
      ]
    }
    const markdown = line.match(markdownPlanLine)
    if (!markdown) return []
    const title = markdown[1]?.trim()
    const detail = markdown[2]?.trim()
    const label = [title, detail].filter(Boolean).join(': ')
    if (!label) return []
    return [{ id: `step-${index + 1}`, label, evidence: null, status: 'pending' as const }]
  })

  if (status === 'completed') {
    return steps.map(step => ({ ...step, status: 'completed' }))
  }
  if (chatTurnStatusIsWorking(status)) {
    const firstPending = steps.findIndex(step => step.status === 'pending')
    if (firstPending >= 0) {
      return steps.map((step, index) => (index === firstPending ? { ...step, status: 'active' } : step))
    }
  }
  return steps
}

export const planForTurn = (turn: ChatTurn, continueLabel: string) => {
  const event = latestPlanEvent(turn.events)
  if (!event) return null
  const result = finalAiRunEvent(turn.events)
  let status: ChatTurnStatus | 'blocked' | 'completed' = turn.status
  if (result?.data.status === 'blocked' || result?.data.completed === false) status = 'blocked'
  else if (result?.data.completed === true) status = 'completed'
  return { event, steps: parseAgentPlan(event.message, status, continueLabel) }
}

export const nonPlanEvents = (events: AutomationRunEvent[]) =>
  events.filter(event => event.type !== 'ai.plan.proposed' && event.type !== 'ai.plan.updated')

export const generationSummary = (event: AutomationRunEvent, t: ViewerTranslator<'viewer.ai.reasoning'>) => {
  if (event.type !== 'ai.model.completed') return null
  const reasoningPresent = event.data.reasoningPresent === true
  const usage = record(event.data.usage)
  const timings = record(event.data.timings)
  const completionTokens = finiteNumber(usage?.completionTokens)
  const predictedMs = finiteNumber(timings?.predictedMs)
  const details = [
    predictedMs === null ? null : `${formatDuration(predictedMs, { compact: true })}`,
    completionTokens === null ? null : t('outputTokens', { count: completionTokens })
  ].filter((value): value is string => Boolean(value))
  return {
    label: reasoningPresent ? t('reasoned') : t('prepared'),
    details
  }
}

export const approvalRequestFromEvent = (event: AutomationRunEvent) => {
  if (event.type !== 'ai.guardrail.triggered' || typeof event.data.program !== 'string') return null
  return {
    id: event.id,
    program: event.data.program,
    reason: event.message
  }
}

const record = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

const finiteNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

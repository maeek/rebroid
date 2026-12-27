import { AUTOMATION_AI_MESSAGE_MAX_LENGTH } from '@rebroid/core/automation/ai-run'
import { cutText } from '@rebroid/core/text/cut-text'
import type { ChatTurn } from './ai-agent-chat-utils'
import type { RunAdHocAiAutomationInput } from '@/shared/contracts/automation'

export type AutomationAiConversationMessage = NonNullable<RunAdHocAiAutomationInput['conversation']>[number]

interface AiConversationEvent {
  type: string
  message: string
}

interface AiConversationTurn {
  events: readonly AiConversationEvent[]
}

const assistantCompletedEventType = 'ai.message.completed'

const lastAssistantText = (turn: AiConversationTurn) =>
  [...turn.events]
    .reverse()
    .find(event => event.type === assistantCompletedEventType)
    ?.message?.trim() ?? ''

/** The messages before a turn, each cut to what a run accepts, so one long answer cannot block the rest of the chat. */
export const conversationBeforeTurn = (
  turnId: string,
  turns: readonly (AiConversationTurn & Pick<ChatTurn, 'id' | 'prompt' | 'status'>)[],
  limit = 20
): AutomationAiConversationMessage[] => {
  const index = turns.findIndex(turn => turn.id === turnId)
  const priorTurns = index === -1 ? turns : turns.slice(0, index)
  return priorTurns
    .flatMap(turn => {
      if (turn.status === 'queued' || turn.status === 'waiting-for-history') return []
      const assistant = lastAssistantText(turn)
      return [
        { role: 'user' as const, content: cutText(turn.prompt, AUTOMATION_AI_MESSAGE_MAX_LENGTH) },
        ...(assistant
          ? [{ role: 'assistant' as const, content: cutText(assistant, AUTOMATION_AI_MESSAGE_MAX_LENGTH) }]
          : [])
      ]
    })
    .slice(-limit)
}

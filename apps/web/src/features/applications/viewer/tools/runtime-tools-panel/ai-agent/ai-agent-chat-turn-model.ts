import type { ChatTurn, ChatTurnStatus } from './ai-agent-chat-utils'

export const visibleChatTurnEvents = (turn: ChatTurn) =>
  turn.events.filter(event => event.type !== 'heartbeat' && event.message.trim().length > 0)

export const chatTurnTitle = (turn: ChatTurn) => {
  if (turn.status === 'waiting-for-history') return 'Waiting for chat history'
  if (turn.status === 'queued') return 'Queued'
  if (turn.status === 'starting') return 'Starting'
  if (turn.status === 'running') return 'Running'
  if (turn.status === 'canceling') return 'Canceling'
  if (turn.status === 'success') return 'Done'
  if (turn.status === 'canceled') return 'Canceled'
  return 'Failed'
}

export const chatTurnStatusIsWorking = (status: ChatTurnStatus | 'blocked' | 'completed') =>
  status === 'starting' || status === 'running' || status === 'canceling'

export const chatTurnIsWorking = (turn: ChatTurn) => chatTurnStatusIsWorking(turn.status)

export const chatTurnHasFinalResponse = (turn: ChatTurn) =>
  turn.events.some(
    event => event.type === 'ai.message.completed' || event.type === 'run.failed' || event.type === 'run.canceled'
  )

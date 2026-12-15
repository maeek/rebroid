import type { ChatTurn, ChatTurnStatus } from './ai-agent-chat-utils'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'

export const visibleChatTurnEvents = (turn: ChatTurn) =>
  turn.events.filter(event => event.type !== 'heartbeat' && event.message.trim().length > 0)

export const chatTurnTitle = (turn: ChatTurn, t: ViewerTranslator<'viewer.ai.status'>) => {
  if (turn.status === 'waiting-for-history') return t('waitingForHistory')
  if (turn.status === 'queued') return t('queued')
  if (turn.status === 'starting') return t('starting')
  if (turn.status === 'running') return t('running')
  if (turn.status === 'canceling') return t('canceling')
  if (turn.status === 'success') return t('done')
  if (turn.status === 'canceled') return t('canceled')
  return t('failed')
}

export const chatTurnStatusIsWorking = (status: ChatTurnStatus | 'blocked' | 'completed') =>
  status === 'starting' || status === 'running' || status === 'canceling'

export const chatTurnIsWorking = (turn: ChatTurn) => chatTurnStatusIsWorking(turn.status)

export const chatTurnHasFinalResponse = (turn: ChatTurn) =>
  turn.events.some(
    event => event.type === 'ai.message.completed' || event.type === 'run.failed' || event.type === 'run.canceled'
  )

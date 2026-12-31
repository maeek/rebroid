import type { Dispatch, RefObject, SetStateAction } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listAdHocAiAutomationRunHistoryAction } from '@/server/orchestrator/automations/automation-run-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import {
  collectLatestRunSequences,
  mergeHistoryTurns,
  sortChatTurnsByRunCreatedAt
} from './ai-agent-chat-session-model'
import { chatTurnFromRun, type ChatTurn } from './ai-agent-chat-utils'

const historyStatus = (status: 'pending' | 'error' | 'success', fetching: boolean): 'loading' | 'ready' | 'failed' => {
  if (fetching || status === 'pending') return 'loading'
  return status === 'error' ? 'failed' : 'ready'
}

export const useAiAgentHistory = ({
  appId,
  attachmentId,
  conversationVersionRef,
  runSequencesRef,
  setTurns
}: {
  appId: string
  attachmentId?: string
  conversationVersionRef: RefObject<number>
  runSequencesRef: RefObject<Map<string, number>>
  setTurns: Dispatch<SetStateAction<ChatTurn[]>>
}) => {
  const query = useQuery({
    queryKey: ['ai-agent-history', appId, attachmentId ?? null],
    queryFn: async () => {
      const version = conversationVersionRef.current
      const history = attachmentId
        ? unwrapActionResult(
            await listAdHocAiAutomationRunHistoryAction({ targetDeviceId: appId, limit: 20, attachmentId })
          )
        : unwrapActionResult(await listAdHocAiAutomationRunHistoryAction({ targetDeviceId: appId, limit: 20 }))
      // A conversation that was reset meanwhile keeps its own turns.
      if (version !== conversationVersionRef.current) return true
      const orderedTurns = sortChatTurnsByRunCreatedAt(history.map(item => chatTurnFromRun(item.run, item.events)))
      for (const [runId, sequence] of collectLatestRunSequences(orderedTurns)) {
        runSequencesRef.current.set(runId, Math.max(sequence, runSequencesRef.current.get(runId) ?? 0))
      }
      setTurns(current => mergeHistoryTurns(current, orderedTurns))
      return true
    },
    // History merges into the live conversation once per mount; live events keep it current afterwards.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false
  })

  const status = historyStatus(query.status, query.isFetching)
  const retryHistory = () => void query.refetch()

  return { historyStatus: status, retryHistory }
}

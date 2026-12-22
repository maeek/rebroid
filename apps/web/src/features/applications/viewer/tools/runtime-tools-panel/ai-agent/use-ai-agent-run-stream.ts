import type { RefObject } from 'react'
import { useRunEventSubscription } from '@/shared/model/live/use-run-event-subscription'
import type { AutomationRunEvent } from '@/shared/contracts/automation'

export const useAiAgentRunStream = ({
  runId,
  appendRunEvents,
  conversationVersionRef,
  runSequencesRef
}: {
  runId: string | undefined
  appendRunEvents: (runId: string, events: AutomationRunEvent[]) => void
  conversationVersionRef: RefObject<number>
  runSequencesRef: RefObject<Map<string, number>>
}) => {
  useRunEventSubscription(runId, () => {
    const version = conversationVersionRef.current
    return {
      after: runSequencesRef.current.get(runId ?? ''),
      isCurrent: () => version === conversationVersionRef.current,
      onEvents: events => appendRunEvents(runId ?? '', events)
    }
  })
}

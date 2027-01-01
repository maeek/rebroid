import type { WorkflowStartCounts } from './change-type-dialog'
import type { AutomationEditorPageProps } from './types'
import type { WorkflowStartChip } from '../steps/canvas/workflow-canvas-model'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

type WorkflowStarts = AutomationEditorPageProps['starts']

/** Counts nothing for a start without a machine. */
const countByKind = (items: readonly { target?: WorkflowTargetRef }[]): Record<WorkflowTargetKind, number> => {
  const counts = { device: 0, 'virtual-machine': 0, 'container-workspace': 0, container: 0 }
  for (const { target } of items) if (target) counts[target.kind] += 1
  return counts
}

/** The schedules and webhook listeners of a workflow. Null when they could not be read. */
export const countStarts = (starts: WorkflowStarts): WorkflowStartCounts | null => {
  if (starts && !starts.ok) return null
  const { schedules, endpoints } = starts?.data ?? { schedules: [], endpoints: [] }
  return {
    schedules: countByKind(schedules),
    listeners: countByKind(endpoints.flatMap(({ listeners }) => listeners))
  }
}

/** What starts a workflow, as the canvas shows it above the first step. */
export const startChipsOf = (starts: WorkflowStarts): WorkflowStartChip[] => {
  if (!starts?.ok) return []
  const { schedules, endpoints } = starts.data
  return [
    ...schedules.map(({ name, enabled }) => ({ kind: 'schedule' as const, label: name, paused: !enabled })),
    ...endpoints
      .filter(({ listeners }) => listeners.length > 0)
      .map(({ name }) => ({ kind: 'webhook' as const, label: name }))
  ]
}

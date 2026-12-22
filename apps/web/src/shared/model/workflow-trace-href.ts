import { pagePath } from '@/shared/navigation/path'

export const workflowTraceHref = (workflowId: string, runId?: string | null) =>
  runId
    ? pagePath('/automations/workflows/[id]/runs/[run]', { id: workflowId, run: runId })
    : pagePath('/automations/workflows/[id]/runs', { id: workflowId })

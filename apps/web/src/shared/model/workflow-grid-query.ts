import { cutText } from '@rebroid/core/text/cut-text'
import { firstSearchParamValue, paginationFromSearchParams, validatedSearchParam } from '@/shared/model/search-params'
import type {
  AutomationsGridQuery,
  AutomationLastStatus,
  AutomationRunStatus,
  AutomationRunTrigger,
  WorkflowRunHistoryQuery
} from '@/shared/contracts/automation'

export type WorkflowGridSearchParams = Record<string, string | string[] | undefined>

const statuses = new Set<AutomationLastStatus>(['never_run', 'running', 'success', 'failed', 'canceled'])
const lastRuns = new Set<NonNullable<AutomationsGridQuery['lastRun']>>(['all', 'never', '7d', '30d', '90d'])

export const workflowGridQueryFromSearchParams = (searchParams: WorkflowGridSearchParams) =>
  ({
    ...paginationFromSearchParams(searchParams),
    q: firstSearchParamValue(searchParams.q)?.trim() || undefined,
    tag: firstSearchParamValue(searchParams.tag)?.trim() || undefined,
    targetDeviceId: firstSearchParamValue(searchParams.targetDeviceId)?.trim() || undefined,
    targetHostId: firstSearchParamValue(searchParams.targetHostId)?.trim() || undefined,
    status: validatedSearchParam(searchParams.status, statuses),
    lastRun: validatedSearchParam(searchParams.lastRun, lastRuns),
    sort: firstSearchParamValue(searchParams.sort)?.trim() || undefined
  }) satisfies AutomationsGridQuery

const runStatuses = new Set<AutomationRunStatus>(['queued', 'running', 'success', 'failed', 'canceled'])
const runSources = new Set<AutomationRunTrigger>(['manual', 'schedule', 'webhook', 'api'])

/** The longest name a container can have. The ids of other machines are shorter. */
export const maxTargetIdLength = 255

// Run history loads further pages by cursor, so the server always renders the first page.
export const historyQueryFromSearchParams = (params: WorkflowGridSearchParams): WorkflowRunHistoryQuery => ({
  pageSize: paginationFromSearchParams({ ...params, pageSize: params.pageSize ?? '50' }).pageSize,
  q: cutText(firstSearchParamValue(params.q)?.trim() ?? '', 200) || undefined,
  sort: firstSearchParamValue(params.sort)?.slice(0, 200) || undefined,
  targetDeviceId: firstSearchParamValue(params.targetDeviceId)?.slice(0, maxTargetIdLength) || undefined,
  targetHostId: firstSearchParamValue(params.targetHostId)?.slice(0, 128) || undefined,
  status: validatedSearchParam(params.status, runStatuses),
  trigger: validatedSearchParam(params.trigger, runSources)
})

import { type ActionResult } from '@/shared/actions/action-result'
import { summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import type { FailureText } from '@/hooks/use-failure-text'
import type { DataGridFilterEntry } from '@/shared/ui/data-grid/data-grid-workspace'

type PlatformGridQuery = {
  q?: string
  ownership?: string
  sort?: string
}

type PlatformGridHrefInput<TQuery extends PlatformGridQuery> = {
  basePath: string
  gridQuery: TQuery
  patch: Partial<TQuery>
}

type PlatformBulkRemoveToast = {
  title: string
  description?: string
  variant?: 'danger'
}

const compactPlatformGridParams = (values: Record<string, string | number | undefined>) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    const text = String(value ?? '').trim()
    const isDefaultOwnership = key === 'ownership' && text === 'managed'
    const isDefaultAllFilter =
      ['usage', 'runtimeKind', 'gmsMode', 'trait', 'attachment', 'deviceStatus'].includes(key) && text === 'all'
    if (text && !isDefaultOwnership && !isDefaultAllFilter) params.set(key, text)
  }
  return params
}

export const buildPlatformGridHref = <TQuery extends PlatformGridQuery>({
  basePath,
  gridQuery,
  patch
}: PlatformGridHrefInput<TQuery>) => {
  const query = { ...gridQuery, ...patch }
  const params = compactPlatformGridParams({
    ...query,
    ownership: query.ownership ?? 'managed'
  })

  return `${basePath}${params.size ? `?${params.toString()}` : ''}`
}

export const summarizePlatformBulkRemoveResults = (
  failureText: FailureText,
  results: Array<PromiseSettledResult<unknown> | ActionResult<unknown>>,
  resourceLabel: string
): PlatformBulkRemoveToast =>
  summarizeBulkResults(
    failureText,
    results,
    `Selected ${resourceLabel}s removed`,
    `Some ${resourceLabel}s could not be removed`
  )

export function createInventoryFilters<Q extends object>(push: (patch: Partial<Q>) => void) {
  const activeFilters: DataGridFilterEntry[] = []
  const defaults: Partial<Q> = {}
  function add<K extends Extract<keyof Q, string>>(id: K, label: string, value: string | undefined, reset: Q[K]) {
    defaults[id] = reset
    if (value === undefined) return
    const onRemove = () => {
      const patch: Partial<Q> = {}
      patch[id] = reset
      push(patch)
    }
    activeFilters.push({ id, label, value, onRemove })
  }
  return { add, activeFilters, resetFilters: () => push(defaults) }
}

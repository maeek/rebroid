import { act, renderHook as renderHookBase } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast, toastFailure } from '@/hooks/use-toast'
import { purgeAllAuditEventsAction, saveAuditRetentionAction } from '@/server/audit/actions'
import { actionError } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { useActivityEventsController } from './use-activity-events-controller'
import type { ActivityEventsTableProps } from './activity-types'

const renderHook = ((callback: Parameters<typeof renderHookBase>[0], options?: Parameters<typeof renderHookBase>[1]) =>
  renderHookBase(callback, { wrapper: QueryClientWrapper, ...options })) as typeof renderHookBase

const { push } = vi.hoisted(() => ({ push: vi.fn<(url: string, options: { scroll: boolean }) => void>() }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ push, refresh: vi.fn() }) }))
vi.mock('@/server/audit/actions', () => ({ purgeAllAuditEventsAction: vi.fn(), saveAuditRetentionAction: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))
const props: ActivityEventsTableProps = {
  application: { id: 'app-1', name: 'Example' },
  result: { events: [], total: 0, page: 1, pageSize: 20, summary: { success: 0, failure: 0, lastEventAt: null } },
  filters: { resourceType: 'device', resourceId: 'app-1', search: 'failed' },
  sorting: [{ id: 'createdAt', desc: true }],
  facets: { actors: [], categories: [], actions: [], resourceTypes: [] },
  auditRetentionDays: 30
}
beforeEach(() => {
  push.mockClear()
  vi.mocked(toastFailure).mockClear()
})
describe('embedded application activity navigation', () => {
  it('keeps external device filters on the device activity tab', () => {
    const { result } = renderHook(() =>
      useActivityEventsController({
        ...props,
        application: {
          id: 'device-1',
          name: 'Phone',
          href: pagePath('/machines/external/[id]/activity', { id: 'device-1' })
        }
      })
    )
    act(() => result.current.resetFilters())
    expect(push).toHaveBeenLastCalledWith('/machines/external/device-1/activity', { scroll: false })
  })

  it('merges rapid filter, sort, and pagination changes before new server props arrive', () => {
    const { result } = renderHook(() => useActivityEventsController({ ...props, application: undefined }))
    act(() => {
      result.current.setFilterValue('actor', 'admin')
      result.current.setFilterValue('outcome', 'failure')
      result.current.setFilterValue('search', 'start')
      result.current.setSorting([{ id: 'action', desc: false }])
      result.current.pushParams({ page: 2, pageSize: 10 })
    })
    const url = new URL(push.mock.lastCall![0], 'https://example.test')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      actor: 'admin',
      outcome: 'failure',
      search: 'start',
      sort: 'action:asc',
      page: '2',
      pageSize: '10'
    })
    act(() => result.current.removeFilter('actor'))
    const cleared = new URL(push.mock.lastCall![0], 'https://example.test')
    expect(cleared.searchParams.has('actor')).toBe(false)
    expect(cleared.searchParams.get('outcome')).toBe('failure')
    expect(cleared.searchParams.get('sort')).toBe('action:asc')
    expect(cleared.searchParams.get('page')).toBe('1')
  })
})

describe('refused audit maintenance', () => {
  const refusal = actionError({ message: 'Only administrators can do this.', code: 'forbidden' })

  it('shows why the purge was refused', async () => {
    vi.mocked(purgeAllAuditEventsAction).mockResolvedValue(refusal)
    const { result } = renderHook(() => useActivityEventsController({ ...props, application: undefined }))
    await act(() => result.current.purgeAll())
    expect(vi.mocked(toast).mock.lastCall?.[0]).toMatchObject({
      detail: 'Only administrators can do this.',
      variant: 'danger'
    })
  })

  it('shows why the retention was refused', async () => {
    vi.mocked(saveAuditRetentionAction).mockResolvedValue(refusal)
    const { result } = renderHook(() => useActivityEventsController({ ...props, application: undefined }))
    await act(async () => result.current.saveRetention(30))
    expect(vi.mocked(toastFailure).mock.lastCall?.[2]).toMatchObject({ message: 'Only administrators can do this.' })
  })
})

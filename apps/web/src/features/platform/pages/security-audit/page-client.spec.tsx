import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { SecurityAuditPageClient } from './page-client'
import type { SecurityAudit } from '@/shared/contracts/security-audit'
import type { PageRead } from '@/shared/model/streamed'

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh: vi.fn() }) }))

const audit = (observed: string): SecurityAudit => ({
  checkedAt: '2026-12-18T12:00:00.000Z',
  checks: [{ id: 'cgroup_namespace', status: 'attention', observed }]
})

describe('the security audit', () => {
  it('names every group before the results are there', () => {
    render(<SecurityAuditPageClient />, { wrapper: QueryClientWrapper })
    expect(screen.getAllByRole('heading', { level: 3 }).length).toBeGreaterThan(5)
    expect(screen.queryByText(/could not/i)).toBeNull()
  })

  it('keeps the last result while a new audit runs', async () => {
    const { rerender } = render(<SecurityAuditPageClient source={{ value: { ok: true, data: audit('host') } }} />, {
      wrapper: QueryClientWrapper
    })
    const next = Promise.withResolvers<PageRead<SecurityAudit>>()
    rerender(<SecurityAuditPageClient source={{ pending: next.promise }} />)
    expect(screen.getByText('host')).toBeInTheDocument()

    await act(async () => next.resolve({ ok: true, data: audit('private') }))
    expect(screen.getByText('private')).toBeInTheDocument()
    expect(screen.queryByText('host')).toBeNull()
  })

  it('says so when it cannot run', () => {
    render(
      <SecurityAuditPageClient source={{ value: { ok: false, failure: { kind: 'unavailable', requestId: 'r-1' } } }} />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByText(/r-1/)).toBeInTheDocument()
  })
})

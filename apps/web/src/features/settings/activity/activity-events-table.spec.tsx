import { fireEvent, render as renderBase, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { ActivityEventsTable } from './activity-events-table'
import { previewActivityProps } from './activity-preview-data'

const render = (ui: Parameters<typeof renderBase>[0], options?: Parameters<typeof renderBase>[1]) =>
  renderBase(ui, { wrapper: QueryClientWrapper, ...options })

vi.mock('next/navigation', () => ({ useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() })) }))
vi.mock('@/server/audit/actions', () => ({ purgeAllAuditEventsAction: vi.fn(), saveAuditRetentionAction: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

describe('audit log workspace', () => {
  it('docks the inspector beside a wide table and marks the open row', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe() {
          this.callback([{ contentRect: { width: 1200 } } as ResizeObserverEntry], this as never)
        }
        disconnect() {}
      }
    )
    try {
      render(<ActivityEventsTable {...previewActivityProps} />)
      const row = screen.getByRole('row', { name: 'Inspect Update trigger by Alex Morgan' })
      fireEvent.keyDown(row, { key: 'Enter' })
      const panel = await screen.findByRole('complementary', { name: 'Event details' })
      expect(within(panel).getByRole('heading', { name: 'Update trigger' })).toBeVisible()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(row).toHaveAttribute('aria-current', 'true')
      fireEvent.keyDown(panel, { key: 'Escape' })
      expect(screen.queryByRole('complementary', { name: 'Event details' })).not.toBeInTheDocument()
      expect(row).not.toHaveAttribute('aria-current')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

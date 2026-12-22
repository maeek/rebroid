import { act, fireEvent, render as renderBase, screen, within } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { purgeAllAuditEventsAction } from '@/server/audit/actions'
import { actionOk, type ActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { ActivityEventsTable } from './activity-events-table'
import { previewActivityProps } from './activity-preview-data'

const render = (ui: Parameters<typeof renderBase>[0], options?: Parameters<typeof renderBase>[1]) =>
  renderBase(ui, { wrapper: QueryClientWrapper, ...options })

vi.mock('next/navigation', () => ({ useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() })) }))
vi.mock('@/server/audit/actions', () => ({ purgeAllAuditEventsAction: vi.fn(), saveAuditRetentionAction: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

describe('audit log workspace', () => {
  it('shows concise rows and opens the complete immutable event with the keyboard', async () => {
    render(<ActivityEventsTable {...previewActivityProps} />)
    const row = screen.getByRole('row', { name: 'Inspect Update trigger by Alex Morgan' })
    expect(within(row).getByRole('cell', { name: /^Alex Morgan$/ })).toBeVisible()
    expect(within(row).queryByText('alex')).not.toBeInTheDocument()
    expect(within(row).queryByText('automation')).not.toBeInTheDocument()
    expect(within(row).queryByText('2026-11-08T09:17:19.369Z')).not.toBeInTheDocument()
    expect(screen.queryByText('none')).not.toBeInTheDocument()
    fireEvent.keyDown(row, { key: 'Enter' })
    const inspector = await screen.findByRole('dialog', { name: 'Update trigger' })
    expect(within(inspector).getByText('automation.trigger.update')).toBeVisible()
    expect(within(inspector).getByText('trigger-8646f9d2-2b10-4be0-a960-33792a0618fb')).toBeVisible()
    expect(within(inspector).getByText('192.0.2.10')).toBeVisible()
    expect(within(inspector).getByText('Example browser')).toBeVisible()
    expect(within(inspector).getByText('Alex Morgan updated Nightly inventory sync')).toBeVisible()
    expect(within(inspector).getByText('{"frequency":"daily","time":"03:00"}')).toBeVisible()
    fireEvent.click(within(inspector).getByRole('radio', { name: 'JSON' }))
    expect(within(inspector).getByRole('region', { name: 'Event data JSON' })).toHaveTextContent('03:00')
    expect(within(inspector).getByRole('button', { name: 'Copy Action' })).toBeInTheDocument()
  })

  it('steps through events from the inspector and filters by the event actor', async () => {
    const push = vi.fn()
    vi.mocked(useRouter).mockReturnValue({ push, refresh: vi.fn(), prefetch: vi.fn() } as never)
    render(<ActivityEventsTable {...previewActivityProps} />)
    fireEvent.keyDown(screen.getByRole('row', { name: 'Inspect Update trigger by Alex Morgan' }), { key: 'Enter' })
    const inspector = await screen.findByRole('dialog', { name: 'Update trigger' })
    expect(within(inspector).getByText('Event 42 · 1 of 4')).toBeVisible()
    expect(within(inspector).getByRole('button', { name: 'Previous event' })).toBeDisabled()
    fireEvent.click(within(inspector).getByRole('button', { name: 'Next event' }))
    expect(await within(inspector).findByText(/· 2 of 4$/)).toBeVisible()
    expect(within(inspector).getByRole('button', { name: 'Previous event' })).toBeEnabled()
    fireEvent.click(within(inspector).getByRole('button', { name: 'Previous event' }))
    fireEvent.click(await within(inspector).findByRole('button', { name: 'Events by Alex Morgan' }))
    expect(push).toHaveBeenCalledWith(expect.stringContaining('actor=alex'), { scroll: false })
  })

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

  it('opens device activity details in the sheet and leaves the grid its device-scoped columns', async () => {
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
      render(
        <ActivityEventsTable
          {...previewActivityProps}
          application={{ id: 'app-reports', name: 'Reports worker' }}
        />
      )
      expect(screen.queryByRole('region', { name: 'Activity summary' })).toBeNull()
      expect(screen.queryByText('Matching events')).toBeNull()
      expect(screen.queryByRole('columnheader', { name: /Target/ })).toBeNull()
      fireEvent.keyDown(screen.getByRole('row', { name: 'Inspect Update trigger by Alex Morgan' }), { key: 'Enter' })
      const sheet = await screen.findByRole('dialog')
      expect(within(sheet).getByRole('heading', { name: 'Update trigger' })).toBeVisible()
      expect(screen.queryByRole('complementary', { name: 'Event details' })).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('labels filters on their interactive inputs and supports searchable actions', async () => {
    render(<ActivityEventsTable {...previewActivityProps} />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const filters = await screen.findByRole('dialog', { name: 'Filter activity' })
    expect(within(filters).getByRole('combobox', { name: 'Actor' })).toBeVisible()
    expect(within(filters).getByRole('combobox', { name: 'Resource type' })).toBeVisible()
    const action = within(filters).getByRole('combobox', { name: 'Action' })
    fireEvent.focus(action)
    fireEvent.change(action, { target: { value: 'trigger' } })
    expect(await screen.findByRole('option', { name: /Update trigger/ })).toBeVisible()
    expect(screen.queryByRole('option', { name: /Start application/ })).not.toBeInTheDocument()
  })

  it('keeps retention and global maintenance out of app activity', () => {
    render(
      <ActivityEventsTable
        {...previewActivityProps}
        application={{ id: 'app-reports', name: 'Reports worker' }}
      />
    )
    expect(screen.queryByText('Retention', { exact: true })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Configure retention' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Activity actions' })).not.toBeInTheDocument()
    const exportUrl = new URL(
      screen.getByRole('link', { name: 'Export CSV' }).getAttribute('href')!,
      'https://example.test'
    )
    expect(exportUrl.searchParams.get('resourceType')).toBe('device')
    expect(exportUrl.searchParams.get('resourceId')).toBe('app-reports')
  })

  it('scopes a virtual machine tab by its resource type and `<hostId>/<uuid>` id', () => {
    render(
      <ActivityEventsTable
        {...previewActivityProps}
        application={{
          id: 'lab-1/6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
          name: 'Build server',
          href: pagePath('/machines/vm/[hostId]/[uuid]', {
            hostId: 'lab-1',
            uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
          }),
          resourceType: 'virtual_machine'
        }}
      />
    )
    const exportUrl = new URL(
      screen.getByRole('link', { name: 'Export CSV' }).getAttribute('href')!,
      'https://example.test'
    )
    expect(exportUrl.searchParams.get('resourceType')).toBe('virtual_machine')
    expect(exportUrl.searchParams.get('resourceId')).toBe('lab-1/6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01')
  })

  it('does not mistake the fixed app scope for a user filter in empty activity', () => {
    render(
      <ActivityEventsTable
        {...previewActivityProps}
        application={{ id: 'app-reports', name: 'Reports worker' }}
        filters={{ resourceType: 'device', resourceId: 'app-reports' }}
        result={{ ...previewActivityProps.result, events: [], total: 0 }}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('No activity yet')
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute(
      'href',
      '/api/activity/export?resourceType=device&resourceId=app-reports&sort=createdAt%3Adesc'
    )
  })

  it('requires explicit purge confirmation and prevents dismissal while it is pending', async () => {
    let finish: ((value: ActionResult<{ purged: number }>) => void) | undefined
    const request = new Promise<ActionResult<{ purged: number }>>(resolve => {
      finish = resolve
    })
    vi.mocked(purgeAllAuditEventsAction).mockReturnValue(request)
    render(<ActivityEventsTable {...previewActivityProps} />)
    fireEvent.click(screen.getByRole('button', { name: 'Activity actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Purge all logs' }))
    const confirm = await screen.findByRole('dialog', { name: 'Purge all activity logs?' })
    expect(confirm).toHaveAccessibleDescription(/Permanently delete all audit events.*outside the current filters/)
    expect(purgeAllAuditEventsAction).not.toHaveBeenCalled()
    const purge = within(confirm).getByRole('button', { name: 'Purge all logs' })
    const confirmation = within(confirm).getByRole('textbox', { name: 'Confirmation text' })
    expect(purge).toBeDisabled()
    fireEvent.change(confirmation, { target: { value: 'purge' } })
    expect(purge).toBeDisabled()
    fireEvent.change(confirmation, { target: { value: 'PURGE' } })
    fireEvent.click(purge)
    expect(await within(confirm).findByRole('button', { name: 'Purging…' })).toBeDisabled()
    expect(within(confirm).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    fireEvent.keyDown(confirm, { key: 'Escape' })
    expect(confirm).toBeVisible()
    await act(async () => {
      finish?.(actionOk({ purged: 4 }))
      await request
    })
    expect(purgeAllAuditEventsAction).toHaveBeenCalledTimes(1)
  })

  it('discloses the bounded export and closes stale inspection when switching apps', async () => {
    const { rerender } = render(
      <ActivityEventsTable
        {...previewActivityProps}
        application={{ id: 'app-a', name: 'First app' }}
        result={{ ...previewActivityProps.result, total: 6000 }}
      />
    )
    expect(screen.getByRole('link', { name: 'Export first 5,000' })).toHaveAttribute(
      'title',
      'Export up to 5,000 matching events in the current sort order'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Update trigger' }))
    expect(await screen.findByRole('dialog', { name: 'Update trigger' })).toBeVisible()
    rerender(
      <ActivityEventsTable
        {...previewActivityProps}
        application={{ id: 'app-b', name: 'Second app' }}
      />
    )
    expect(screen.queryByRole('dialog', { name: 'Update trigger' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute(
      'href',
      '/api/activity/export?resourceType=device&resourceId=app-b&sort=createdAt%3Adesc'
    )
  })

  it('shows audit labels, counts and retention in the active language', () => {
    renderWithLocale(<ActivityEventsTable {...previewActivityProps} />, 'pl', { wrapper: QueryClientWrapper })
    expect(
      screen.getByRole('row', { name: 'Szczegóły: Aktualizacja wyzwalacza, wykonawca: Alex Morgan' })
    ).toBeVisible()
    const summary = screen.getByLabelText('Podsumowanie aktywności')
    expect(within(summary).getByText('30 dni')).toBeVisible()
  })
})

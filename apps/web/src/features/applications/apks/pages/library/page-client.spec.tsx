import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { ApkLibraryPageClient } from './page-client'
import type { ApkLibraryData, ApkLibraryEntry } from '@/shared/contracts/apk-library'

vi.mock('next/navigation', () => ({
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search)
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const entry = (name: string, apps: ApkLibraryEntry['apps']): ApkLibraryEntry => ({
  id: name,
  originalName: 'stockroom.apk',
  displayName: name,
  sha256: name,
  packageName: 'com.example.stockroom',
  sizeBytes: 100,
  ownerUserIds: [],
  isShared: false,
  uploads: 1,
  apps,
  googlePlayServices: null,
  inspectionEvidence: [],
  rules: []
})

afterEach(() => window.history.replaceState(null, '', '/'))

describe('APK review device links', () => {
  it('gives an opened APK its own address over the same list, keeping the filters', () => {
    window.history.replaceState(null, '', '/registry/apks?status=ready')
    const data: ApkLibraryData = { entries: [entry('Stockroom', [])], canDelete: false, canBlock: false }
    const { rerender } = render(<ApkLibraryPageClient initialData={data} />)
    fireEvent.click(screen.getByRole('row', { name: 'Review Stockroom' }))
    expect(window.location.pathname + window.location.search).toBe('/registry/apks/Stockroom?status=ready')
    rerender(<ApkLibraryPageClient initialData={data} />)
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Stockroom' })).getByRole('button', { name: 'Close' }))
    expect(window.location.pathname + window.location.search).toBe('/registry/apks?status=ready')
  })

  it('opens the APK referenced by the app and clears only the app link when closed', () => {
    const id = '6d8b5e09-e4bf-4568-9aa9-0572237c04d3'
    window.history.replaceState(null, '', `/registry/apks?status=ready&app=${id}`)
    const data: ApkLibraryData = {
      entries: [entry('Stockroom beta', []), entry('Stockroom', [{ id, name: 'Warehouse QA' }])],
      canDelete: false,
      canBlock: false
    }
    render(<ApkLibraryPageClient initialData={data} />)
    const inspector = screen.getByRole('dialog', { name: /^Stockroom$/ })
    expect(within(inspector).getByText('Warehouse QA')).toBeVisible()
    expect(within(inspector).queryByRole('link', { name: /Create device/ })).not.toBeInTheDocument()
    fireEvent.click(within(inspector).getByRole('button', { name: 'Close' }))
    expect(window.location.search).toBe('?status=ready')
  })
})

it('keeps review-only accounts in the review workflow and distinguishes a filter with no results', () => {
  const empty = { entries: [], canBlock: false, canDelete: false }
  const { rerender } = render(<ApkLibraryPageClient initialData={empty} />)
  expect(screen.getByRole('heading', { name: 'No APKs yet' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Upload APK' })).not.toBeInTheDocument()
  window.history.replaceState(null, '', '/registry/apks?status=blocked')
  rerender(<ApkLibraryPageClient initialData={empty} />)
  expect(screen.getByRole('heading', { name: 'No matching results' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(window.location.search).toBe('')
})

it.each([false, true])('offers review filters and refresh in the toolbar (loading %s)', loading => {
  render(
    <ApkLibraryPageClient
      initialData={{ entries: [], canBlock: true, canDelete: true }}
      loading={loading}
    />
  )
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Filters' })).toHaveProperty('disabled', loading)
  expect(screen.getByRole('button', { name: 'Refresh APK review' })).toBeInTheDocument()
})

it.each([
  [false, false, [], ['Block', 'Delete']],
  [true, false, ['Block'], ['Delete']],
  [false, true, ['Delete'], ['Block']],
  [true, true, ['Block', 'Delete'], []]
])('shows review actions only with their permissions (block %s, delete %s)', (canBlock, canDelete, shown, hidden) => {
  window.history.replaceState(null, '', '/registry/apks/Stockroom')
  render(<ApkLibraryPageClient initialData={{ entries: [entry('Stockroom', [])], canBlock, canDelete }} />)
  const inspector = within(screen.getByRole('dialog', { name: /^Stockroom$/ }))
  for (const name of shown) expect(inspector.getByRole('button', { name: new RegExp(name) })).toBeVisible()
  for (const name of hidden) expect(inspector.queryByRole('button', { name: new RegExp(name) })).not.toBeInTheDocument()
})

it('returns the address to the list after the open APK is deleted', async () => {
  window.history.replaceState(null, '', '/registry/apks/Stockroom?status=ready')
  vi.mocked(sendBff).mockResolvedValue({ changed: ['Stockroom'], skipped: [], bytesFreed: 100 })
  vi.mocked(getBff).mockResolvedValue({ entries: [], canBlock: false, canDelete: true })
  render(<ApkLibraryPageClient initialData={{ entries: [entry('Stockroom', [])], canBlock: false, canDelete: true }} />)
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Stockroom' })).getByRole('button', { name: /Delete/ }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: /Delete/ })).getByRole('button', { name: /Delete/ }))
  await waitFor(() => expect(window.location.pathname + window.location.search).toBe('/registry/apks?status=ready'))
})

describe('the menu of a row', () => {
  const openMenu = async (name: string) => {
    fireEvent.contextMenu(screen.getByRole('row', { name: `Review ${name}` }))
    return screen.findByRole('menu')
  }
  const used = entry('Warehouse', [{ id: '6d8b5e09-e4bf-4568-9aa9-0572237c04d3', name: 'Warehouse QA' }])

  it('offers what the details offer, and says why a file that is in use stays', async () => {
    render(<ApkLibraryPageClient initialData={{ entries: [used], canBlock: true, canDelete: true }} />)
    const menu = await openMenu('Warehouse')
    expect(within(menu).getByRole('menuitem', { name: 'View details' })).toBeVisible()
    expect(within(menu).getByRole('menuitem', { name: 'Block APK' })).toHaveAttribute('data-variant', 'danger')
    expect(within(menu).queryByRole('menuitem', { name: 'Unblock APK' })).toBeNull()
    const remove = within(menu).getByRole('menuitem', { name: 'Delete file' })
    expect(remove).toHaveAttribute('data-disabled')
    expect(remove).toHaveAccessibleDescription(/Warehouse QA/)
  })

  it('only opens the details without the permission to change anything', async () => {
    render(
      <ApkLibraryPageClient initialData={{ entries: [entry('Stockroom', [])], canBlock: false, canDelete: false }} />
    )
    expect(within(await openMenu('Stockroom')).getAllByRole('menuitem')).toHaveLength(1)
  })
})

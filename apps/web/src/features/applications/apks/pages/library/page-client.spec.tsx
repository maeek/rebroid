import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { stubViewport } from '@/shared/testing/viewport'
import { ApkLibraryPageClient } from './page-client'
import type { ApkLibraryData, ApkLibraryEntry } from '@/shared/contracts/apk-library'

vi.mock('next/navigation', async () => {
  const address = await import('@/shared/testing/address-search-params')
  return {
    usePathname: address.useAddressPathname,
    useSearchParams: address.useAddressSearchParams
  }
})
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

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('APK review device links', () => {
  it('gives an opened APK its own address over the same list, keeping the filters', () => {
    window.history.replaceState(null, '', '/registry/apks?status=ready')
    const data: ApkLibraryData = {
      entries: [entry('Stockroom', [])],
      canDelete: false,
      canBlock: false
    }
    render(<ApkLibraryPageClient initialData={data} />)
    fireEvent.click(screen.getByRole('row', { name: 'Review Stockroom' }))
    expect(window.location.pathname + window.location.search).toBe('/registry/apks/Stockroom?status=ready')
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Stockroom' }), { key: 'Escape' })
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
    fireEvent.keyDown(inspector, { key: 'Escape' })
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

describe('the details beside the list', () => {
  const inUse = entry('Warehouse', [{ id: '6d8b5e09-e4bf-4568-9aa9-0572237c04d3', name: 'Warehouse QA' }])
  const data: ApkLibraryData = {
    entries: [entry('Stockroom', []), inUse],
    canBlock: true,
    canDelete: true
  }
  const panel = () => screen.queryByRole('complementary')
  const row = (name: string) => screen.getByRole('row', { name: `Review ${name}` })
  const address = () => window.location.pathname + window.location.search
  beforeEach(() => {
    stubViewport('roomy')
    window.history.replaceState(null, '', '/registry/apks?status=ready')
  })

  it('leave the list and uploads in use, and follow the row a person chooses', () => {
    render(
      <ApkLibraryPageClient
        initialData={data}
        canUpload
      />
    )
    fireEvent.click(row('Stockroom'))
    expect(panel()).toHaveAccessibleName('Details of Stockroom')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(address()).toBe('/registry/apks/Stockroom?status=ready')
    expect(screen.getByRole('button', { name: 'Upload APK' })).toBeEnabled()

    const steps = window.history.length
    fireEvent.click(row('Warehouse'))
    expect(panel()).toHaveAccessibleName('Details of Warehouse')
    expect(within(panel()!).getByText('Warehouse QA')).toBeVisible()
    expect(within(panel()!).queryByRole('link', { name: 'Open full page' })).toBeNull()
    expect(address()).toBe('/registry/apks/Warehouse?status=ready')
    expect(window.history.length).toBe(steps)
  })

  it.each([
    ['Back', () => window.history.back()],
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
    ['its button', () => fireEvent.click(screen.getByRole('button', { name: 'Close details' }))]
  ])('close with %s, and keep the filters chosen meanwhile', async (_, leave) => {
    render(<ApkLibraryPageClient initialData={data} />)
    fireEvent.click(row('Stockroom'))
    fireEvent.click(screen.getByRole('button', { name: /^Remove Status/ }))
    await waitFor(() => expect(address()).toBe('/registry/apks/Stockroom'))
    act(() => void leave())
    await waitFor(() => expect(panel()).toBeNull())
    await waitFor(() => expect(address()).toBe('/registry/apks'))
  })

  it('have the actions in their menu, with the reason why one cannot run', async () => {
    render(<ApkLibraryPageClient initialData={data} />)
    fireEvent.click(row('Warehouse'))
    fireEvent.click(within(panel()!).getByRole('button', { name: 'Open row actions' }))
    const menu = within(await screen.findByRole('menu'))
    expect(menu.getAllByRole('menuitem').map(item => item.firstChild?.nextSibling?.textContent)).toEqual([
      'Block APK',
      'Delete file'
    ])
    expect(menu.getByRole('menuitem', { name: 'Delete file' })).toHaveAccessibleDescription('Used by Warehouse QA')
  })

  it('have no menu for an account that may change nothing', () => {
    render(<ApkLibraryPageClient initialData={{ ...data, canBlock: false, canDelete: false }} />)
    fireEvent.click(row('Warehouse'))
    expect(within(panel()!).queryByRole('button', { name: 'Open row actions' })).toBeNull()
  })

  it('open for the APK of a device, and drop the device from the address once closed', () => {
    window.history.replaceState(null, '', `/registry/apks?app=${inUse.apps[0].id}`)
    render(<ApkLibraryPageClient initialData={data} />)
    expect(panel()).toHaveAccessibleName('Details of Warehouse')
    fireEvent.click(screen.getByRole('button', { name: 'Close details' }))
    expect(panel()).toBeNull()
    expect(address()).toBe('/registry/apks')
  })

  it('stay open behind the question before a delete, and go with the APK', async () => {
    vi.mocked(sendBff).mockResolvedValue({ changed: ['Stockroom'], skipped: [], bytesFreed: 100 })
    vi.mocked(getBff).mockResolvedValue({ ...data, entries: [inUse] })
    render(<ApkLibraryPageClient initialData={data} />)
    fireEvent.click(row('Stockroom'))
    fireEvent.click(within(panel()!).getByRole('button', { name: 'Open row actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete file' }))
    const question = await screen.findByRole('dialog', { name: /Delete/ })
    expect(screen.getByRole('complementary', { hidden: true })).toHaveAttribute('aria-label', 'Details of Stockroom')
    fireEvent.click(within(question).getByRole('button', { name: /Delete/ }))
    await waitFor(() => expect(address()).toBe('/registry/apks?status=ready'))
    expect(screen.queryByRole('complementary', { hidden: true })).toBeNull()
  })
})

it.each(['phone', 'desktop'] as const)('says in the drawer why a file in use stays (%s)', size => {
  stubViewport(size)
  window.history.replaceState(null, '', '/registry/apks/Warehouse')
  render(
    <ApkLibraryPageClient
      initialData={{
        entries: [entry('Warehouse', [{ id: 'a', name: 'QA' }])],
        canBlock: false,
        canDelete: true
      }}
    />
  )
  const drawer = within(screen.getByRole('dialog', { name: 'Warehouse' }))
  expect(drawer.queryAllByRole('button', { name: 'Close' })).toHaveLength(size === 'phone' ? 0 : 1)
  expect(drawer.getByRole('button', { name: 'Delete file' })).toBeDisabled()
  expect(drawer.getByRole('button', { name: 'Delete file' })).toHaveAccessibleDescription(
    'Cannot be deleted: Used by QA'
  )
})

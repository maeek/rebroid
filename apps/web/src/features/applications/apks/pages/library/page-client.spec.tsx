import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { ApkLibraryPageClient } from './page-client'
import type { ApkLibraryEntry } from '@/shared/contracts/apk-library'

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
})

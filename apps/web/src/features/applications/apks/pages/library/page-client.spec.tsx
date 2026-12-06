import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApkLibraryPageClient } from './page-client'
import type { ApkLibraryData, ApkLibraryEntry } from '@/shared/contracts/apk-library'

vi.mock('next/navigation', () => ({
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
  it('opens the APK referenced by the app and clears only the app link when closed', () => {
    const id = '6d8b5e09-e4bf-4568-9aa9-0572237c04d3'
    window.history.replaceState(null, '', `/admin/apk-review?status=ready&app=${id}`)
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
  expect(screen.getByRole('heading', { name: 'No APKs to review' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Upload APK' })).not.toBeInTheDocument()
  window.history.replaceState(null, '', '/admin/apk-review?status=blocked')
  rerender(<ApkLibraryPageClient initialData={empty} />)
  expect(screen.getByRole('heading', { name: 'No matching results' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(window.location.search).toBe('')
})

it.each([false, true])('offers review filters and refresh in the title header (loading %s)', loading => {
  render(
    <ApkLibraryPageClient
      initialData={{ entries: [], canBlock: true, canDelete: true }}
      loading={loading}
    />
  )
  const header = screen.getByRole('banner')
  const controls = within(header)
  expect(controls.queryByRole('searchbox')).not.toBeInTheDocument()
  expect(controls.getByRole('button', { name: 'Filters' })).toHaveProperty('disabled', loading)
  expect(controls.getByRole('button', { name: 'Refresh APK review' })).toBeInTheDocument()
})

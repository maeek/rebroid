import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { uploadApkWithProgress } from '@/features/applications/apks/upload'
import { getBff } from '@/lib/http/bff'
import { ApkLibraryPageClient } from './page-client'
import type { ApkLibraryData, ApkLibraryEntry } from '@/shared/contracts/apk-library'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search)
}))
vi.mock('@/features/applications/apks/upload', () => ({ uploadApkWithProgress: vi.fn() }))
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

const adminData: ApkLibraryData = { entries: [], canDelete: true, canBlock: true, canPublish: true }
const published = {
  id: 'apk-1',
  ownerUserId: null,
  isShared: true,
  originalName: 'stockroom.apk',
  sizeBytes: 4,
  sha256: 'fixture',
  extractedIconDataUrl: null,
  displayName: 'Stockroom',
  packageName: 'com.example.stockroom',
  googlePlayServices: { verdict: 'not_detected' as const, evidence: [], analysisVersion: 1 },
  createdAt: '',
  updatedAt: ''
}

afterEach(() => window.history.replaceState(null, '', '/'))

describe('APK library app links', () => {
  it('opens the APK referenced by the app and clears only the app link when closed', () => {
    const id = '6d8b5e09-e4bf-4568-9aa9-0572237c04d3'
    window.history.replaceState(null, '', `/platform/apks?status=ready&app=${id}`)
    const data: ApkLibraryData = {
      entries: [
        entry('Stockroom beta', []),
        {
          ...entry('Stockroom', [{ id, name: 'Warehouse QA' }]),
          selectableUploadId: '4a9f1104-5278-4496-a856-c28a0f1f402b'
        }
      ],
      canDelete: false,
      canBlock: false,
      canPublish: false
    }
    render(<ApkLibraryPageClient initialData={data} />)
    const inspector = screen.getByRole('dialog', { name: /^Stockroom$/ })
    expect(within(inspector).getByText('Warehouse QA')).toBeVisible()
    expect(within(inspector).getByRole('link', { name: inventoryLabels.fromApk })).toHaveAttribute(
      'href',
      '/apps/new?apk=4a9f1104-5278-4496-a856-c28a0f1f402b'
    )
    fireEvent.click(within(inspector).getByRole('button', { name: 'Close' }))
    expect(window.location.search).toBe('?status=ready')
  })
})

it('retains the page-wide drag overlay across child elements and publishes valid files in a mixed drop', async () => {
  vi.mocked(getBff).mockResolvedValue({
    ...adminData,
    entries: [{ ...entry('Stockroom', []), isShared: true }]
  })
  vi.mocked(uploadApkWithProgress)
    .mockRejectedValueOnce(new Error('This APK was blocked.'))
    .mockResolvedValueOnce(published)
  render(<ApkLibraryPageClient initialData={adminData} />)

  const blocked = new File(['apk'], 'blocked.apk')
  const accepted = new File(['apk'], 'stockroom.APK')
  const ignored = new File(['text'], 'notes.txt')
  const dataTransfer = { types: ['Files'], files: [blocked, ignored, accepted] }
  fireEvent.dragEnter(window, { dataTransfer })
  expect(screen.getByText('Drop APKs to share')).toBeVisible()
  fireEvent.dragEnter(screen.getByRole('heading', { name: 'APK library' }), { dataTransfer })
  fireEvent.dragLeave(window, { dataTransfer })
  expect(screen.getByText('Drop APKs to share')).toBeVisible()

  fireEvent.drop(window, { dataTransfer })

  expect(screen.queryByText('Drop APKs to share')).not.toBeInTheDocument()
  expect(await screen.findByText('1 of 3 shared · 1 failed · 1 skipped')).toBeVisible()
  expect(screen.getByText('This APK was blocked.')).toBeVisible()
  expect(screen.getByText('Choose an .apk file.')).toBeVisible()
  expect(uploadApkWithProgress).toHaveBeenCalledTimes(2)
  expect(uploadApkWithProgress).toHaveBeenLastCalledWith(
    expect.objectContaining({ file: accepted, destination: 'library' })
  )
  expect(getBff).toHaveBeenCalledWith('/api/bff/apk-library')
})

it('opens a native multiple-file picker from the header button and shares the selected APKs', async () => {
  vi.mocked(getBff).mockResolvedValue(adminData)
  vi.mocked(uploadApkWithProgress).mockResolvedValue(published)
  render(<ApkLibraryPageClient initialData={adminData} />)
  const picker = screen.getByLabelText('APK files to share')
  const click = vi.spyOn(picker, 'click')

  fireEvent.click(screen.getByRole('button', { name: 'Upload APKs' }))
  expect(click).toHaveBeenCalledOnce()
  expect(picker).toHaveAttribute('multiple')
  fireEvent.change(picker, { target: { files: [new File(['apk'], 'stockroom.apk')] } })

  await waitFor(() => expect(uploadApkWithProgress).toHaveBeenCalledOnce())
  expect(await screen.findByText('1 of 1 shared')).toBeVisible()
})

it('keeps publication unavailable to a reviewer who is not an administrator', () => {
  render(<ApkLibraryPageClient initialData={{ ...adminData, canPublish: false }} />)
  fireEvent.drop(window, { dataTransfer: { types: ['Files'], files: [new File(['apk'], 'stockroom.apk')] } })
  expect(screen.queryByRole('button', { name: 'Upload APKs' })).not.toBeInTheDocument()
  expect(uploadApkWithProgress).not.toHaveBeenCalled()
})

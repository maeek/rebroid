import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { uploadApkWithProgress } from '@/features/applications/apks/upload'
import { getBff } from '@/lib/http/bff'
import { OperatorApksClient } from './operator-client'

vi.mock('next/navigation', async () => {
  const address = await import('@/shared/testing/address-search-params')
  return {
    usePathname: address.useAddressPathname,
    useSearchParams: address.useAddressSearchParams
  }
})
vi.mock('@/features/applications/apks/upload', () => ({ uploadApkWithProgress: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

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

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

it('retains the page-wide drag overlay across child elements and privately uploads valid files in a mixed drop', async () => {
  vi.mocked(getBff).mockResolvedValue([published])
  vi.mocked(uploadApkWithProgress)
    .mockRejectedValueOnce(new Error('This APK was blocked.'))
    .mockResolvedValueOnce(published)
  render(
    <>
      <OperatorApksClient
        entries={[]}
        canCreate
        canUpload
        canPublish
      />
      <Toaster />
    </>
  )

  const blocked = new File(['apk'], 'blocked.apk')
  const accepted = new File(['apk'], 'stockroom.APK')
  const ignored = new File(['text'], 'notes.txt')
  const dataTransfer = { types: ['Files'], files: [blocked, ignored, accepted] }
  fireEvent.dragEnter(window, { dataTransfer })
  expect(screen.getByText('Drop APKs to upload')).toBeVisible()
  fireEvent.dragEnter(screen.getByRole('button', { name: 'Upload APK' }), { dataTransfer })
  fireEvent.dragLeave(window, { dataTransfer })
  expect(screen.getByText('Drop APKs to upload')).toBeVisible()

  fireEvent.drop(window, { dataTransfer })

  expect(screen.queryByText('Drop APKs to upload')).not.toBeInTheDocument()
  const draft = within(screen.getByRole('dialog', { name: 'Upload APK' }))
  expect(draft.getByRole('radio', { name: 'Only me' })).toBeChecked()
  expect(uploadApkWithProgress).not.toHaveBeenCalled()
  fireEvent.click(draft.getByRole('button', { name: 'Upload privately' }))
  const result = await screen.findByTestId('toast-warning')
  expect(result).toHaveTextContent('1 of 3 uploaded')
  expect(result).toHaveTextContent('1 failed · 1 skipped')
  expect(screen.getByText('This APK was blocked.')).toBeVisible()
  expect(screen.getByText('Choose an .apk file.')).toBeVisible()
  expect(uploadApkWithProgress).toHaveBeenCalledTimes(2)
  expect(uploadApkWithProgress).toHaveBeenLastCalledWith(
    expect.objectContaining({ file: accepted, destination: 'account' })
  )
  expect(getBff).toHaveBeenCalledWith('/api/bff/apks')
})

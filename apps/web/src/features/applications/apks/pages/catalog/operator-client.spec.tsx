import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { uploadApkWithProgress } from '@/features/applications/apks/upload'
import { getBff } from '@/lib/http/bff'
import { stubViewport } from '@/shared/testing/viewport'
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

it('shares a multi-file selection only after choosing the audience and confirming the upload', async () => {
  vi.mocked(getBff).mockResolvedValue([published])
  vi.mocked(uploadApkWithProgress).mockResolvedValue(published)
  render(
    <>
      <OperatorApksClient
        entries={[]}
        canUpload
        canPublish
      />
      <Toaster />
    </>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Upload APK' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Upload APK' }))
  const picker = dialog.getByLabelText('APK files')
  const click = vi.spyOn(picker, 'click')
  fireEvent.click(dialog.getByRole('button', { name: 'Choose files' }))
  expect(click).toHaveBeenCalledOnce()
  expect(picker).toHaveAttribute('multiple')
  const files = [new File(['a'], 'first.apk'), new File(['b'], 'second.apk')]
  fireEvent.change(picker, { target: { files } })
  expect(dialog.getByRole('list', { name: 'Selected files' })).toHaveTextContent('first.apk')
  fireEvent.click(dialog.getByRole('radio', { name: 'All library users' }))
  expect(dialog.getByText('Everyone with APK library access can use these files on their devices.')).toBeVisible()
  expect(uploadApkWithProgress).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button', { name: 'Upload and share' }))
  expect(await screen.findByText('2 APKs uploaded and shared')).toBeVisible()
  expect(uploadApkWithProgress).toHaveBeenCalledTimes(2)
  for (const file of files)
    expect(uploadApkWithProgress).toHaveBeenCalledWith(expect.objectContaining({ file, destination: 'library' }))
})

it.each([
  { canUpload: true, canPublish: false, action: 'Upload privately', destination: 'account' },
  { canUpload: false, canPublish: true, action: 'Upload and share', destination: 'library' }
])(
  'offers only the allowed audience for $destination uploads',
  async ({ canUpload, canPublish, action, destination }) => {
    vi.mocked(getBff).mockResolvedValue([published])
    vi.mocked(uploadApkWithProgress).mockResolvedValue(published)
    render(
      <OperatorApksClient
        entries={[]}
        canUpload={canUpload}
        canPublish={canPublish}
      />
    )
    const file = new File(['a'], 'first.apk')
    fireEvent.drop(window, { dataTransfer: { types: ['Files'], files: [file] } })
    const dialog = within(screen.getByRole('dialog', { name: 'Upload APK' }))
    expect(dialog.queryByRole('radiogroup')).not.toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: action }))
    await waitFor(() =>
      expect(uploadApkWithProgress).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ file, destination }))
    )
  }
)

it('discards the files and sharing selection when the user cancels', async () => {
  render(
    <OperatorApksClient
      entries={[]}
      canUpload
      canPublish
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Upload APK' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Upload APK' }))
  fireEvent.change(dialog.getByLabelText('APK files'), { target: { files: [new File(['a'], 'first.apk')] } })
  fireEvent.click(dialog.getByRole('radio', { name: 'All library users' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  fireEvent.click(screen.getByRole('button', { name: 'Upload APK' }))
  expect(screen.getByRole('radio', { name: 'Only me' })).toBeChecked()
  expect(screen.getByRole('button', { name: 'Upload privately' })).toBeDisabled()
  expect(uploadApkWithProgress).not.toHaveBeenCalled()
})

it('lets the operator add and remove dropped files inside the dialog before uploading', () => {
  render(
    <OperatorApksClient
      entries={[]}
      canUpload
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Upload APK' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Upload APK' }))
  const choose = dialog.getByRole('button', { name: 'Choose files' })
  fireEvent.drop(choose, { dataTransfer: { types: ['Files'], files: [new File(['a'], 'notes.txt')] } })
  const confirm = dialog.getByRole('button', { name: 'Upload privately' })
  expect(confirm).toBeDisabled()
  fireEvent.drop(dialog.getByRole('button', { name: 'Add files' }), {
    dataTransfer: { types: ['Files'], files: [new File(['b'], 'scanner.apk')] }
  })
  expect(confirm).toBeEnabled()
  fireEvent.click(dialog.getByRole('button', { name: 'Remove scanner.apk' }))
  expect(confirm).toBeDisabled()
  expect(uploadApkWithProgress).not.toHaveBeenCalled()
})

it('allows a create-only operator to use a shared exact file without publication or upload', () => {
  window.history.replaceState(null, '', '/registry/apks/apk-1')
  render(
    <OperatorApksClient
      entries={[published]}
      canCreate
    />
  )
  const inspector = within(screen.getByRole('dialog', { name: 'Stockroom' }))
  expect(inspector.getByText(published.sha256)).toBeVisible()
  expect(inspector.getByRole('link', { name: 'Create device with this APK' })).toHaveAttribute(
    'href',
    '/machines/new/android?apk=apk-1'
  )
  expect(screen.queryByRole('button', { name: 'Publish shared APK' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Upload APK' })).not.toBeInTheDocument()
})

it('keeps an empty read-only library distinct from a failed refresh', async () => {
  render(
    <OperatorApksClient
      entries={[]}
      canCreate
    />
  )
  expect(screen.getByText('Your saved packages and APKs shared by an administrator appear here.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Upload APK' })).not.toBeInTheDocument()
  fireEvent.drop(window, { dataTransfer: { types: ['Files'], files: [new File(['b'], 'scanner.apk')] } })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(uploadApkWithProgress).not.toHaveBeenCalled()
  const refresh = screen.getByRole('button', { name: 'Refresh APK library' })
  vi.mocked(getBff).mockRejectedValueOnce(new Error('Connection interrupted.')).mockResolvedValueOnce([])
  fireEvent.click(refresh)
  expect(await screen.findByRole('heading', { name: 'Could not refresh APKs' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'No APKs yet' })).not.toBeInTheDocument()
  fireEvent.click(refresh)
  expect(await screen.findByRole('heading', { name: 'No APKs yet' })).toBeVisible()
})

it.each([false, true])('keeps Filters in the toolbar and search in its dialog (loading %s)', loading => {
  render(
    <OperatorApksClient
      entries={[]}
      canUpload
      canPublish
      loading={loading}
    />
  )
  const filters = screen.getByRole('button', { name: 'Filters' })
  expect(filters).toHaveProperty('disabled', loading)
  if (!loading) {
    fireEvent.click(filters)
    expect(within(screen.getByRole('dialog')).getByRole('searchbox', { name: 'Search APKs' })).toBeEnabled()
  }
})

it('filters accessible APKs by their content hash and lets the operator clear the query independently', async () => {
  const second = { ...published, id: 'my-apk', originalName: 'other.apk', displayName: 'Other', sha256: 'different' }
  render(<OperatorApksClient entries={[published, second]} />)
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
  const filters = within(screen.getByRole('dialog'))
  fireEvent.change(filters.getByRole('searchbox'), { target: { value: 'FIXTURE' } })
  fireEvent.click(filters.getByRole('button', { name: 'Done' }))
  expect(await screen.findByText('Stockroom')).toBeVisible()
  expect(screen.queryByText('Other')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Remove Contains text filter' }))
  expect(await screen.findByText('Other')).toBeVisible()
})

it('keeps the list and says so when the address names an APK the account cannot see', () => {
  window.history.replaceState(null, '', '/registry/apks/blocked')
  render(<OperatorApksClient entries={[published]} />)
  expect(screen.getByText('Stockroom')).toBeVisible()
  expect(screen.getByText('This APK is unavailable in your library.')).toBeVisible()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it.each([true, false])('offers in the menu of a row what the details offer (create %s)', async canCreate => {
  render(
    <OperatorApksClient
      entries={[published]}
      canCreate={canCreate}
    />
  )
  fireEvent.contextMenu(screen.getAllByRole('row')[1])
  const menu = within(await screen.findByRole('menu'))
  const links = menu.queryAllByRole('menuitem').filter(item => item.hasAttribute('href'))
  expect(links.map(link => link.getAttribute('href'))).toEqual(canCreate ? ['/machines/new/android?apk=apk-1'] : [])
  fireEvent.click(menu.getByRole('menuitem', { name: 'View details' }))
  expect(window.location.pathname).toBe('/registry/apks/apk-1')
})

it('shows an APK beside the list where there is room, with the way to a device', () => {
  stubViewport('roomy')
  window.history.replaceState(null, '', '/registry/apks')
  render(
    <OperatorApksClient
      entries={[published]}
      canCreate
    />
  )
  fireEvent.click(screen.getAllByRole('row')[1])
  expect(window.location.pathname).toBe('/registry/apks/apk-1')
  expect(screen.queryByRole('dialog')).toBeNull()
  const panel = within(screen.getByRole('complementary', { name: 'Details of Stockroom' }))
  expect(within(panel.getByRole('region', { name: 'File details' })).getByText(published.sha256)).toBeVisible()
  expect(panel.getByRole('link', { name: 'Create device with this APK' })).toHaveAttribute(
    'href',
    '/machines/new/android?apk=apk-1'
  )
  expect(panel.queryByRole('button', { name: 'Open row actions' })).toBeNull()
})

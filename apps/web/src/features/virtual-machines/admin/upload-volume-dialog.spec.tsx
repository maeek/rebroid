// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { UploadVolumeDialog } from './upload-volume-dialog'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/virtual-machines/storage-pools/lab-1/pool',
  useRouter: () => ({ push: vi.fn(), refresh, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))

const upload = vi.hoisted(() => ({ uploadVolumeImage: vi.fn() }))
vi.mock('./upload-volume-image', async importOriginal => ({
  ...(await importOriginal<typeof import('./upload-volume-image')>()),
  uploadVolumeImage: upload.uploadVolumeImage
}))

const pool = { hostId: 'lab-1', uuid: 'a2000000-0000-4000-8000-000000000001', name: 'images', path: '/var/lib/images' }

const open = () => {
  const onOpenChange = vi.fn()
  render(
    <UploadVolumeDialog
      open
      pool={pool}
      onOpenChange={onOpenChange}
    />,
    { wrapper: QueryClientWrapper }
  )
  return onOpenChange
}

const choose = (file: File) => {
  // The picker is a hidden input behind a button, so it has no role to query by.
  // eslint-disable-next-line testing-library/no-node-access
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
  fireEvent.change(input, { target: { files: [file] } })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('UploadVolumeDialog', () => {
  it('uploads the file, shows progress with a cancel, then closes and refreshes', async () => {
    let finish: () => void = () => {}
    upload.uploadVolumeImage.mockImplementation(
      (_file: File, _target: unknown, options: { onProgress: (percent: number) => void }) =>
        new Promise<void>(resolve => {
          options.onProgress(40)
          finish = resolve
        })
    )
    const onOpenChange = open()
    await screen.findByRole('dialog')
    choose(new File(['abc'], 'disk.qcow2'))
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(await screen.findByRole('progressbar')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel upload' })).toBeEnabled()
    expect(upload.uploadVolumeImage.mock.calls[0][1]).toEqual({
      hostId: 'lab-1',
      poolUuid: pool.uuid,
      name: 'disk.qcow2'
    })
    finish()
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(refresh).toHaveBeenCalled()
  })
})

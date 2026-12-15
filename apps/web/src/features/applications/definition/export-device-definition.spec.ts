import { renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { exportDeviceDefinition } from './export-device-definition'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const deviceId = '0b8f8a1e-5d4c-4a8e-9a43-3f0c4c3ad111'
let clicked: { download: string; href: string; connected: boolean }[]

beforeEach(() => {
  clicked = []
  vi.useFakeTimers()
  vi.mocked(toast).mockClear()
  URL.createObjectURL = vi.fn(() => 'blob:definition')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ download: this.download, href: this.href, connected: this.isConnected })
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('downloads the file under its server name and says so', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response('kind: ManagedDevice\n', {
          headers: {
            'content-disposition': `attachment; filename="Signal.rebroid.yaml"; filename*=UTF-8''Signal.rebroid.yaml`
          }
        })
      )
    )
  )
  await exportDeviceDefinition(renderHook(() => useFailureText()).result.current, deviceId)

  // Firefox only starts a download from a link in the document, and an immediately revoked URL can cancel it.
  expect(clicked).toEqual([{ download: 'Signal.rebroid.yaml', href: 'blob:definition', connected: true }])
  expect(screen.queryByRole('link', { hidden: true })).toBeNull()
  expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:definition')
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'Definition exported',
      description: expect.stringContaining('Signal.rebroid.yaml')
    })
  )
})

it('explains a refused export without downloading anything', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        Response.json({ ok: false, error: { code: 'not_found', message: 'Application not found.' } }, { status: 404 })
      )
    )
  )
  await exportDeviceDefinition(renderHook(() => useFailureText()).result.current, deviceId)
  expect(clicked).toEqual([])
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Could not export the device', variant: 'danger' })
  )
})

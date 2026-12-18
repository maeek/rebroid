import { afterEach, expect, it, vi } from 'vitest'
import { uploadVolumeImage, VolumeUploadError } from './upload-volume-image'

class FakeUploadRequest {
  static last: FakeUploadRequest | null = null
  static reply = { status: 201, response: null as unknown }
  method = ''
  url = ''
  headers: Record<string, string> = {}
  body: unknown = null
  status = 0
  response: unknown = null
  responseType = ''
  upload: { onprogress: ((event: Partial<ProgressEvent>) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  onloadend: (() => void) | null = null
  constructor() {
    FakeUploadRequest.last = this
  }
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  abort() {
    this.onabort?.()
  }
  send(body: unknown) {
    this.body = body
    this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 })
    this.status = FakeUploadRequest.reply.status
    this.response = FakeUploadRequest.reply.response
    this.onload?.()
    this.onloadend?.()
  }
}

afterEach(() => vi.unstubAllGlobals())

const target = { hostId: 'lab-1', poolUuid: 'a2000000-0000-4000-8000-000000000001', name: 'disk.qcow2' }

it('sends the file itself as raw bytes to the edge transfer route and reports progress', async () => {
  vi.stubGlobal('XMLHttpRequest', FakeUploadRequest)
  FakeUploadRequest.reply = { status: 201, response: {} }
  const file = new File(['0123456789'], 'disk.qcow2')
  const progress = vi.fn()

  await uploadVolumeImage(file, target, { onProgress: progress })

  const request = FakeUploadRequest.last!
  expect(request.method).toBe('POST')
  expect(request.url).toBe(
    '/virtual-machines/transfer/volumes?host=lab-1&pool=a2000000-0000-4000-8000-000000000001&name=disk.qcow2'
  )
  expect(request.headers).toEqual({
    'Content-Type': 'application/octet-stream',
    'X-Rebroid-Volume-Upload': '1'
  })
  expect(request.body).toBe(file)
  expect(progress).toHaveBeenCalledWith(50)
})

it.each([
  [403, { code: 'forbidden' }, 'forbidden'],
  [409, { code: 'conflict' }, 'exists'],
  [409, { code: 'invalid_state' }, 'inactive'],
  [507, { code: 'insufficient_space' }, 'noSpace'],
  [413, { code: 'payload_too_large' }, 'tooLarge'],
  [503, { code: 'host_unavailable' }, 'unavailable'],
  [500, { code: 'internal', message: 'raw' }, 'failed']
])('maps status %i to a safe reason', async (status, response, reason) => {
  vi.stubGlobal('XMLHttpRequest', FakeUploadRequest)
  FakeUploadRequest.reply = { status, response }
  const failure = await uploadVolumeImage(new File(['x'], 'disk.qcow2'), target).catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(VolumeUploadError)
  expect((failure as VolumeUploadError).reason).toBe(reason)
  expect((failure as VolumeUploadError).message).not.toContain('raw')
})

it('cancels the request when the signal aborts', async () => {
  class Hanging extends FakeUploadRequest {
    override send() {}
  }
  vi.stubGlobal('XMLHttpRequest', Hanging)
  const controller = new AbortController()
  const upload = uploadVolumeImage(new File(['x'], 'disk.qcow2'), target, { signal: controller.signal })
  controller.abort()
  await expect(upload).rejects.toMatchObject({ name: 'AbortError' })
})

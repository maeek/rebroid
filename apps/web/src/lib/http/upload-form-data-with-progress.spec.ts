import { expect, it, vi } from 'vitest'
import { uploadFormDataWithProgress } from './upload-form-data-with-progress'

class FailingUploadRequest {
  static response: unknown
  status = 0
  response: unknown = null
  responseType = ''
  timeout = 0
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  ontimeout: (() => void) | null = null
  onloadend: (() => void) | null = null
  open() {}
  abort() {}
  send() {
    this.status = 400
    this.response = FailingUploadRequest.response
    this.onload?.()
    this.onloadend?.()
  }
}

it.each([
  {
    name: 'an ActionResult failure',
    response: {
      ok: false,
      requestId: 'r',
      error: { message: 'APK is too large.', code: 'validation', requestId: 'r' }
    },
    message: 'APK is too large.'
  },
  { name: 'a partial envelope', response: { error: { message: 'Disk is full.' } }, message: 'Disk is full.' },
  { name: 'a top-level message only', response: { message: 'Legacy message.' }, message: 'Upload failed.' },
  { name: 'an empty body', response: null, message: 'Upload failed.' }
])('reports $name with the envelope error message', async ({ response, message }) => {
  FailingUploadRequest.response = response
  vi.stubGlobal('XMLHttpRequest', FailingUploadRequest)
  try {
    await expect(
      uploadFormDataWithProgress({ url: '/upload', body: new FormData(), failureMessage: 'Upload failed.' })
    ).rejects.toThrow(message)
  } finally {
    vi.unstubAllGlobals()
  }
})

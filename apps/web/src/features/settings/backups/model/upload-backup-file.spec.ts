import { afterEach, expect, it, vi } from 'vitest'
import { uploadBackupFile } from './upload-backup-file'

class FakeUploadRequest {
  static last: FakeUploadRequest | null = null
  static reply: { status: number; response: unknown } = { status: 201, response: null }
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

const stored = {
  fileName: 'rebroid-backup-20261213T100000Z.zip',
  sizeBytes: 10,
  modifiedAt: '',
  manifest: null,
  newerVersion: null
}

it('streams the file as raw bytes to the edge transfer route with its original name', async () => {
  vi.stubGlobal('XMLHttpRequest', FakeUploadRequest)
  FakeUploadRequest.reply = { status: 201, response: stored }
  const file = new File(['0123456789'], 'my backup.zip', { type: 'application/zip' })
  const progress = vi.fn()

  await expect(uploadBackupFile(file, { onProgress: progress })).resolves.toEqual(stored)

  const request = FakeUploadRequest.last!
  expect(request.method).toBe('POST')
  expect(request.url).toBe('/backups/transfer/upload?purpose=console')
  expect(request.headers).toEqual({
    'Content-Type': 'application/octet-stream',
    'X-Rebroid-Backup-Upload': '1',
    'X-Rebroid-Backup-Name': 'my%20backup.zip'
  })
  expect(request.body).toBe(file)
  expect(progress).toHaveBeenCalledWith(50)
})

it('explains orchestrator refusals in the console words', async () => {
  vi.stubGlobal('XMLHttpRequest', FakeUploadRequest)
  FakeUploadRequest.reply = {
    status: 507,
    response: { statusCode: 507, code: 'insufficient_space', message: 'raw message' }
  }
  await expect(uploadBackupFile(new File(['x'], 'a.zip'))).rejects.toMatchObject({
    message: 'There is not enough free space in the backups directory.',
    failure: { messageKey: 'errors.orchestrator.insufficient_space', code: 'upstream_error' }
  })
  FakeUploadRequest.reply = { status: 502, response: null }
  await expect(uploadBackupFile(new File(['x'], 'a.zip'))).rejects.toThrow('Could not upload the backup.')
})

it('refuses an answer that does not describe a stored backup', async () => {
  vi.stubGlobal('XMLHttpRequest', FakeUploadRequest)
  FakeUploadRequest.reply = { status: 201, response: { fileName: '../web.sqlite', sizeBytes: 10 } }
  await expect(uploadBackupFile(new File(['x'], 'a.zip'))).rejects.toThrow('Could not upload the backup.')
  FakeUploadRequest.reply = { status: 201, response: null }
  await expect(uploadBackupFile(new File(['x'], 'a.zip'))).rejects.toThrow('Could not upload the backup.')
})

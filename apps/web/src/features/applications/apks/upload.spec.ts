import { createHash, webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { uploadFormDataWithProgress } from '@/lib/http/upload-form-data-with-progress'
import { uploadApkWithProgress } from './upload'

vi.mock('@/lib/http/upload-form-data-with-progress', () => ({ uploadFormDataWithProgress: vi.fn() }))

const contents = 'fixture APK'
const sha256 = createHash('sha256').update(contents).digest('hex')
const saved = { id: 'saved-apk', sha256, sizeBytes: contents.length }
const file = () => new File([contents], 'fixture.apk')
const fetchLookup = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('fetch', fetchLookup)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('reuses an exact match without sending the APK body', async () => {
  fetchLookup.mockResolvedValue(Response.json(saved))
  vi.mocked(uploadFormDataWithProgress).mockResolvedValue(saved)
  const onProgress = vi.fn()

  await expect(
    uploadApkWithProgress({ file: file(), onProgress, failureMessage: 'APK upload failed.' })
  ).resolves.toEqual(saved)
  expect(fetchLookup).toHaveBeenCalledWith(`/api/apks/lookup?sha256=${sha256}`, expect.any(Object))
  expect(uploadFormDataWithProgress).not.toHaveBeenCalled()
  expect(onProgress).toHaveBeenCalledWith(100)
})

it.each([null, { ...saved, sha256: 'different' }])('streams a file without an exact saved match', async match => {
  fetchLookup.mockResolvedValue(Response.json(match))
  vi.mocked(uploadFormDataWithProgress).mockResolvedValue(saved)
  const apk = file()

  await expect(uploadApkWithProgress({ file: apk, failureMessage: 'APK upload failed.' })).resolves.toEqual(saved)
  const { body, url } = vi.mocked(uploadFormDataWithProgress).mock.calls[0][0]
  expect(url).toBe('/api/apks/upload')
  expect(body.get('apk')).toBe(apk)
})

it('uploads normally when lookup is unavailable', async () => {
  fetchLookup.mockRejectedValue(new Error('Lookup unavailable'))
  vi.mocked(uploadFormDataWithProgress).mockResolvedValue(saved)

  await expect(uploadApkWithProgress({ file: file(), failureMessage: 'APK upload failed.' })).resolves.toEqual(saved)
  expect(uploadFormDataWithProgress).toHaveBeenCalledOnce()
})

it('starts streaming when the lookup budget expires during the local file read', async () => {
  const apk = file()
  const bytes = Promise.withResolvers<ArrayBuffer>()
  vi.spyOn(apk, 'arrayBuffer').mockReturnValue(bytes.promise)
  const deadline = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
  vi.mocked(uploadFormDataWithProgress).mockResolvedValue(saved)

  const upload = uploadApkWithProgress({ file: apk, failureMessage: 'APK upload failed.' })
  expect(uploadFormDataWithProgress).not.toHaveBeenCalled()
  deadline.abort()
  await expect(upload).resolves.toEqual(saved)
  bytes.resolve(new ArrayBuffer(16))
  await bytes.promise
  expect(fetchLookup).not.toHaveBeenCalled()
})

it('avoids buffering APKs over the browser hashing limit', async () => {
  const apk = file()
  vi.spyOn(apk, 'size', 'get').mockReturnValue(128 * 1024 * 1024 + 1)
  const read = vi.spyOn(apk, 'arrayBuffer')
  vi.mocked(uploadFormDataWithProgress).mockResolvedValue(saved)

  await expect(uploadApkWithProgress({ file: apk, failureMessage: 'APK upload failed.' })).resolves.toEqual(saved)
  expect(read).not.toHaveBeenCalled()
  expect(fetchLookup).not.toHaveBeenCalled()
  expect(uploadFormDataWithProgress).toHaveBeenCalledOnce()
})

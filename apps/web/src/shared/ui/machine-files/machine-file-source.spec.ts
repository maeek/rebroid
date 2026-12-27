import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { uploadFormDataWithProgress } from '@/lib/http/upload-form-data-with-progress'
import { ActionResultError, actionError, actionOk } from '@/shared/actions/action-result'
import { machineFilesAt } from './machine-file-source'
import { sessionFilesOf } from './session-files'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/lib/http/upload-form-data-with-progress', () => ({ uploadFormDataWithProgress: vi.fn() }))

const send = vi.mocked(uploadFormDataWithProgress)

beforeEach(() => vi.clearAllMocks())

it('finds the files of an SSH session below it', async () => {
  const files = sessionFilesOf(
    '/api/bff/remote-desktops/office/sessions',
    'wss://rebroid.test/console/remote/sessions/5f2c8d1e'
  )
  const root = '/api/bff/remote-desktops/office/sessions/5f2c8d1e/files'
  expect(files).toMatchObject({ queryKey: ['session-files', '5f2c8d1e'], maxUploadBytes: machineFileLimits.upload })
  expect(files).not.toHaveProperty('start')
  expect(files.downloadHref('q&a/żółć.txt')).toBe(`${root}/content?path=q%26a%2F%C5%BC%C3%B3%C5%82%C4%87.txt`)
  const { signal } = new AbortController()
  await files.list('q&a', signal)
  expect(getBff).toHaveBeenCalledWith(`${root}?path=q%26a`, signal)
})

it('sends a file to a folder, and fails with the words of the server', async () => {
  const files = machineFilesAt('/api/bff/one/files', { queryKey: ['one'] })
  const file = new File(['x'], 'a b.txt')
  const { signal } = new AbortController()
  const onProgress = vi.fn()
  send.mockResolvedValueOnce(actionOk({ name: 'a b (1).txt' }))
  await expect(files.upload('Downloads/x', file, { signal, onProgress })).resolves.toEqual({ name: 'a b (1).txt' })
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ url: '/api/bff/one/files/upload?path=Downloads%2Fx&name=a+b.txt', signal, onProgress })
  )
  expect(send.mock.calls[0]![0].body.get('file')).toBeInstanceOf(File)
  send.mockResolvedValueOnce(actionError({ message: 'The machine takes no files.', code: 'forbidden' }))
  await expect(files.upload('Downloads', file)).rejects.toBeInstanceOf(ActionResultError)
})

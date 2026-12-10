import { afterEach, expect, it, vi } from 'vitest'
import { toActionError } from '@/server/actions/safe-action'
import { orchestratorAppRuntimeClient } from './runtime-client'

afterEach(() => vi.unstubAllGlobals())

it.each([
  [409, 'runtime_file_exists', 'runtime_file_exists'],
  [409, 'runtime_busy', 'conflict'],
  [413, 'too_large', 'validation'],
  [403, 'runtime_file_scope', 'forbidden']
] as const)('translates upload failure %s/%s into the public result', async (status, upstreamCode, publicCode) => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ code: upstreamCode, message: 'private diagnostic' }, { status }))
  )
  const result = orchestratorAppRuntimeClient.uploadDataFileStream(
    '00000000-0000-4000-8000-000000000001',
    new ReadableStream(),
    '/data',
    'multipart/form-data',
    { actor: { isPlatformAdmin: false } }
  )
  const error = await result.then(
    () => {
      throw new Error('Expected upload failure')
    },
    (cause: unknown) => toActionError(cause, 'fixture')
  )
  expect(error).toMatchObject({ code: publicCode, status, requestId: 'fixture' })
  expect(error.message).not.toContain('private diagnostic')
})

it.each([
  [false, 'shared-storage'],
  [true, 'all']
] as const)('sends where the caller may change files (admin: %s)', async (isPlatformAdmin, scope) => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ deleted: true, path: '/data/media/0/a', type: 'file' }))
  vi.stubGlobal('fetch', fetch)
  await orchestratorAppRuntimeClient.deleteRuntimeFile('00000000-0000-4000-8000-000000000001', '/data/media/0/a', {
    isPlatformAdmin
  })
  const [, init] = fetch.mock.calls[0] as [unknown, RequestInit]
  expect(new Headers(init.headers).get('x-rebroid-file-scope')).toBe(scope)
})

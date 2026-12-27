import { expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { workspaceFileSource } from './workspace-file-source'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

it('opens Downloads of a container first, and takes files up to the limit of containers', async () => {
  const files = workspaceFileSource('ws-1')
  expect(files).toMatchObject({
    queryKey: ['container-files', 'ws-1'],
    start: 'Downloads',
    maxUploadBytes: 64 * 1024 ** 2
  })
  expect(files.downloadHref('.config/a&b')).toBe(
    '/api/bff/container-workspaces/ws-1/files/content?path=.config%2Fa%26b'
  )
  const { signal } = new AbortController()
  await files.list('', signal)
  expect(getBff).toHaveBeenCalledWith('/api/bff/container-workspaces/ws-1/files?path=', signal)
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonRequestVoid } from '@/server/orchestrator/request'
import { deleteRemoteDesktopsOfUsers } from './delete-remote-desktops'

vi.mock('@/server/orchestrator/request', () => ({ jsonRequestVoid: vi.fn() }))
const request = vi.mocked(jsonRequestVoid)

describe('deleting the remote desktops of deleted accounts', () => {
  beforeEach(() => {
    request.mockReset()
  })

  it('propagates failures so the maintenance job retries', async () => {
    request.mockRejectedValue(new Error('unavailable'))
    await expect(deleteRemoteDesktopsOfUsers(['user'])).rejects.toThrow('unavailable')
  })
})

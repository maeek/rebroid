import { beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonRequestVoid } from '@/server/orchestrator/request'
import { deleteRemoteDesktopsOfUsers } from './delete-remote-desktops'

vi.mock('@/server/orchestrator/request', () => ({ jsonRequestVoid: vi.fn() }))
const request = vi.mocked(jsonRequestVoid)
const path = '/remote-desktops/owners/delete'

describe('deleting the remote desktops of deleted accounts', () => {
  beforeEach(() => {
    request.mockReset()
  })

  it('sends each deleted account once, in bounded batches', async () => {
    const owners = Array.from({ length: 260 }, (_, index) => `owner-${index}`)
    const signal = AbortSignal.timeout(1000)
    await deleteRemoteDesktopsOfUsers([...owners, owners[0]], signal)
    expect(request).toHaveBeenCalledTimes(2)
    expect(request).toHaveBeenNthCalledWith(1, path, 'POST', { ownerUserIds: owners.slice(0, 256) }, { signal })
    expect(request).toHaveBeenNthCalledWith(2, path, 'POST', { ownerUserIds: owners.slice(256) }, { signal })
  })

  it('propagates failures so the maintenance job retries', async () => {
    request.mockRejectedValue(new Error('unavailable'))
    await expect(deleteRemoteDesktopsOfUsers(['user'])).rejects.toThrow('unavailable')
  })
})

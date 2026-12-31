import { beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonRequestVoid } from '@/server/orchestrator/request'
import { clearContainerWorkspaceOwners } from './clear-container-workspace-owners'

vi.mock('@/server/orchestrator/request', () => ({ jsonRequestVoid: vi.fn() }))
const request = vi.mocked(jsonRequestVoid)

describe('clearing container workspace owners', () => {
  beforeEach(() => {
    request.mockReset()
  })

  it('propagates failures so the maintenance job retries', async () => {
    request.mockRejectedValue(new Error('unavailable'))
    await expect(clearContainerWorkspaceOwners(['user'])).rejects.toThrow('unavailable')
  })
})

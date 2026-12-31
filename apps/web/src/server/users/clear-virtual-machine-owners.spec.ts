import { beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonRequestVoid } from '@/server/orchestrator/request'
import { clearVirtualMachineOwners } from './clear-virtual-machine-owners'

vi.mock('@/server/orchestrator/request', () => ({ jsonRequestVoid: vi.fn() }))
const request = vi.mocked(jsonRequestVoid)

describe('clearing virtual machine owners', () => {
  beforeEach(() => {
    request.mockReset()
  })

  it('propagates failures so the maintenance job retries', async () => {
    request.mockRejectedValue(new Error('unavailable'))
    await expect(clearVirtualMachineOwners(['user'])).rejects.toThrow('unavailable')
  })
})

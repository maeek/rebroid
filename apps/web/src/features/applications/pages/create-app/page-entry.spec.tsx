import { describe, expect, it, vi } from 'vitest'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { CreateAppPageEntry } from './page-entry'

const { loadExternalDeviceInventory, getCurrentUserContext } = vi.hoisted(() => ({
  loadExternalDeviceInventory: vi.fn(),
  getCurrentUserContext: vi.fn()
}))

vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`Redirect to ${path}`)
  }
}))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext }))
vi.mock('@/server/orchestrator/external-devices/operations', () => ({ loadExternalDeviceInventory }))

describe('app creation and device registration', () => {
  it('opens app creation without checking the external broker', async () => {
    getCurrentUserContext.mockResolvedValue({
      permissions: { 'applications:create': true }
    })

    expect((await CreateAppPageEntry()).type).toBe(OrchestratorPageBoundary)
    expect(loadExternalDeviceInventory).not.toHaveBeenCalled()
  })

  it('keeps app creation closed to operators who can only enroll devices', async () => {
    getCurrentUserContext.mockResolvedValue({ permissions: { 'devices:enroll-external': true } })
    loadExternalDeviceInventory.mockResolvedValue({
      devices: [],
      availability: { enabled: true, status: 'available' },
      canEnroll: true,
      canConnect: true,
      administrator: false,
      userId: 'owner'
    })

    await expect(CreateAppPageEntry()).rejects.toThrow('Redirect to /devices')
    expect(loadExternalDeviceInventory).not.toHaveBeenCalled()
  })
})

import { expect, it, vi } from 'vitest'
import { listApplicationNames } from '../applications/application-gallery-query'
import { externalDeviceClient } from '../external-devices/client'
import { listWorkflowDeviceNames } from './workflow-device-options'

vi.mock('../applications/application-gallery-query', () => ({ listApplicationNames: vi.fn() }))
vi.mock('../external-devices/client', () => ({ externalDeviceClient: { availability: vi.fn(), list: vi.fn() } }))
vi.mock('../external-devices/configured', () => ({ externalDevicesConfigured: () => true }))
vi.mock('../features', () => ({ readWhileOn: (_key: string, read: () => unknown) => read() }))

it('names the managed devices first, then the external devices the account owns', async () => {
  vi.mocked(listApplicationNames).mockResolvedValue([{ id: 'managed', name: 'Lab device' }])
  vi.mocked(externalDeviceClient.availability, { partial: true }).mockResolvedValue({ enabled: true })
  vi.mocked(externalDeviceClient.list, { partial: true, deep: true }).mockResolvedValue([
    { id: 'phone', name: 'Phone', ownerUserId: 'owner' },
    { id: 'foreign', name: 'Other phone', ownerUserId: 'other' }
  ])
  const user = { ownerUserId: 'owner', isPlatformAdmin: true, permissions: { 'devices:use-external': true } }
  expect(await listWorkflowDeviceNames(user as unknown as Parameters<typeof listWorkflowDeviceNames>[0])).toEqual([
    { id: 'managed', name: 'Lab device', kind: 'managed' },
    { id: 'phone', name: 'Phone', kind: 'external' }
  ])
})

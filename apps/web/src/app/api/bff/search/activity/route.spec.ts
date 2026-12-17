import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, POST } from './route'

const mocks = vi.hoisted(() => ({ admin: vi.fn(), list: vi.fn(), read: vi.fn() }))
vi.mock('@/server/http/route-handler', () => ({ runRouteHandler: (context: () => Promise<unknown>) => context() }))
vi.mock('@/server/audit/audit-messages', async () => {
  const { englishAuditMessages } = await import('@/shared/model/audit-event-presentation')
  return { getAuditMessages: async () => englishAuditMessages }
})
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: mocks.admin }))
vi.mock('@/server/persistence/audit-repository', () => ({ listAuditEvents: mocks.list, readAuditEvent: mocks.read }))
const url = 'https://localhost/api/bff/search/activity'
const search = (body: unknown) => POST(new Request(url, { method: 'POST', body: JSON.stringify(body) }))
beforeEach(() => {
  mocks.admin.mockResolvedValue({})
})

describe('audit search', () => {
  it('pins device scope independently of grid filters and returns a limited preview', async () => {
    mocks.list.mockReturnValue({
      events: [
        {
          id: 7,
          actorLabel: 'Operator',
          action: 'auth.login.success',
          resourceLabel: 'Scanner',
          createdAt: '2026-01-02T10:00:00Z',
          details: { internal: 'private' }
        }
      ]
    })
    const hits = await search({
      deviceId: 'this-device',
      params: 'resourceId=other&resourceType=user&actor=42&sort=action:asc&page=9',
      q: 'scanner'
    })
    expect(mocks.admin).toHaveBeenCalledWith('api')
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceId: 'this-device',
        resourceType: 'device',
        actorUserId: '42',
        search: 'scanner'
      }),
      { sorting: [{ id: 'action', desc: false }], page: 1, pageSize: 8 }
    )
    expect(hits).toEqual([{ id: 7, title: 'Sign in', detail: 'Operator · Scanner · 2026-01-02T10:00:00Z' }])
  })
  it('checks current authorization before either preview or opening', async () => {
    mocks.admin.mockRejectedValue(new Error('Forbidden'))
    await expect(search({ params: '', q: 'name' })).rejects.toThrow('Forbidden')
    await expect(GET(new Request(url + '?id=7'))).rejects.toThrow('Forbidden')
    expect(mocks.list).not.toHaveBeenCalled()
    expect(mocks.read).not.toHaveBeenCalled()
  })
  it('requires an event in the same scope when selected', async () => {
    mocks.read.mockReturnValue(undefined)
    await expect(GET(new Request(url + '?id=7&deviceId=this-device'))).rejects.toMatchObject({ status: 404 })
    expect(mocks.read).toHaveBeenCalledWith(7, 'this-device', undefined)
  })
  it('scopes a virtual machine by its host and UUID', async () => {
    mocks.list.mockReturnValue({ events: [] })
    await search({
      deviceId: 'lab-1/6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
      resourceType: 'virtual_machine',
      params: 'resourceId=other&resourceType=user',
      q: ''
    })
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceId: 'lab-1/6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
        resourceType: 'virtual_machine'
      }),
      expect.anything()
    )
    mocks.read.mockReturnValue(undefined)
    await expect(GET(new Request(url + '?id=7&deviceId=lab-1%2Fx&resourceType=virtual_machine'))).rejects.toMatchObject(
      { status: 404 }
    )
    expect(mocks.read).toHaveBeenCalledWith(7, 'lab-1/x', 'virtual_machine')
  })
  it('refuses a resource type it does not scope', async () => {
    await expect(search({ deviceId: 'x', resourceType: 'user', params: '', q: '' })).rejects.toMatchObject({
      status: 400
    })
  })
})

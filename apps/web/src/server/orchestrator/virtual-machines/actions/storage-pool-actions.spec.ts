import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { accountContext, onlyResult, virtualMachineHostStatus } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import {
  activateStoragePoolsAction,
  approveGuestToolsAction,
  createDiskVolumeAction,
  createStoragePoolAction,
  downloadGuestToolsAction,
  removeStoragePoolAction,
  removeVolumesAction,
  setStoragePoolsAutostartAction
} from './storage-pool-actions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))

const poolUuid = 'a2000000-0000-4000-8000-000000000001'
const host = virtualMachineHostStatus({ refreshedAt: '2026-12-18T10:00:00.000Z' })
const pool = {
  hostId: 'lab-1',
  uuid: poolUuid,
  name: 'images',
  state: 'running',
  autostart: true,
  capacityBytes: 410,
  allocationBytes: 351,
  availableBytes: 59,
  type: 'dir',
  path: '/var/lib/images'
}
const fetchMock = vi.fn()

const signIn = (admin: boolean) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue(accountContext({ isPlatformAdmin: admin }))

const answer = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(body === null ? new Response(null, { status }) : Response.json(body, { status }))

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { url: new URL(url), init: init as RequestInit & { headers: Headers | Record<string, string> } }
}

const header = (name: string) => {
  const { headers } = lastCall().init
  return headers instanceof Headers ? headers.get(name) : headers[name]
}

const audited = () => vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event)

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'user-1', username: 'admin' } as never)
  signIn(true)
})

describe('storage pool actions', () => {
  it('approves guest tools and starts their download', async () => {
    answer(null, 204)
    expect(
      await approveGuestToolsAction({ hostId: 'lab-1', poolUuid, volumeName: 'tools.iso', approved: true })
    ).toMatchObject({ ok: true })
    expect(lastCall().url.pathname).toBe(
      `/api/v1/virtual-machines/hosts/lab-1/storage-pools/${poolUuid}/volumes/tools.iso/guest-tools`
    )
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ approved: true })

    const url = 'https://example.org/tools.iso'
    answer({ volume: 'tools.iso', sizeBytes: 40_000 }, 202)
    expect(await downloadGuestToolsAction({ hostId: 'lab-1', poolUuid, url, sha256: null })).toMatchObject({
      ok: true,
      data: { volume: 'tools.iso' }
    })
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ url, sha256: null })
    expect(audited().map(({ action, resourceLabel }) => [action, resourceLabel])).toEqual([
      ['virtual_machine.volume.guest_tools', 'tools.iso'],
      ['virtual_machine.volume.guest_tools_download', 'tools.iso']
    ])
  })

  it('sets autostart with the flag in the body', async () => {
    answer({ host, pool: { ...pool, autostart: false } })
    expect(await onlyResult(setStoragePoolsAutostartAction([{ hostId: 'lab-1', poolUuid }], false))).toMatchObject({
      ok: true,
      data: { pool: { autostart: false } }
    })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/lab-1/storage-pools/${poolUuid}/autostart`)
    expect(lastCall().init.method).toBe('PUT')
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ enabled: false })
    expect(audited()).toEqual([
      expect.objectContaining({
        action: 'virtual_machine.pool.autostart',
        resourceLabel: 'images',
        details: { hostId: 'lab-1', enabled: false }
      })
    ])
  })

  it('removes a pool', async () => {
    answer(null, 204)
    expect(await removeStoragePoolAction({ hostId: 'lab-1', poolUuid })).toMatchObject({ ok: true })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/lab-1/storage-pools/${poolUuid}`)
    expect(lastCall().init.method).toBe('DELETE')
  })

  it('deletes a volume by name', async () => {
    answer(null, 204)
    expect(await onlyResult(removeVolumesAction('lab-1', poolUuid, ['web disk.qcow2']))).toMatchObject({ ok: true })
    expect(lastCall().url.pathname).toBe(
      `/api/v1/virtual-machines/hosts/lab-1/storage-pools/${poolUuid}/volumes/web%20disk.qcow2`
    )
    expect(lastCall().init.method).toBe('DELETE')
    expect(header('x-rebroid-vm-scope')).toBe('all')
  })

  it('refuses a volume delete without a name or for a non-administrator', async () => {
    expect(await onlyResult(removeVolumesAction('lab-1', poolUuid, ['']))).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    signIn(false)
    expect(await onlyResult(removeVolumesAction('lab-1', poolUuid, ['a.img']))).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('creates a pool and sends the validated body', async () => {
    answer({ host, pool }, 201)
    const input = { name: 'images', type: 'dir', path: '/var/lib/images', autostart: true, start: false } as const
    expect(await createStoragePoolAction({ hostId: 'lab-1', pool: input })).toMatchObject({
      ok: true,
      data: { pool: { uuid: poolUuid } }
    })
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/lab-1/storage-pools')
    expect(lastCall().init.method).toBe('POST')
    expect(header('x-rebroid-vm-scope')).toBe('all')
    expect(JSON.parse(String(lastCall().init.body))).toEqual(input)
  })

  it.each([
    ['name', '../x.qcow2', 20],
    ['sizeGiB', 'data.qcow2', 513]
  ])('refuses a disk by its %s before calling the orchestrator', async (field, name, sizeGiB) => {
    expect(await createDiskVolumeAction({ hostId: 'lab-1', poolUuid, name, sizeGiB })).toMatchObject({
      ok: false,
      error: { code: 'validation', fieldErrors: { [field]: expect.any(Array) } }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a creation by a non-administrator', async () => {
    signIn(false)
    const result = await createStoragePoolAction({
      hostId: 'lab-1',
      pool: {
        name: 'images',
        type: 'dir',
        path: '/var/lib/images',
        autostart: false,
        start: false
      }
    })
    expect(result).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('is for administrators only and needs the feature', async () => {
    signIn(false)
    expect(await removeStoragePoolAction({ hostId: 'lab-1', poolUuid })).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
    signIn(true)
    vi.mocked(requireFeature).mockRejectedValue(new Error('disabled'))
    expect(await onlyResult(activateStoragePoolsAction([{ hostId: 'lab-1', poolUuid }]))).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

import { expect, it, vi } from 'vitest'
import { GET as getIcon } from '@/app/api/bff/apks/[id]/icon/route'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../current-user'
import { emptyRequest } from '../request'
import { loadApkLibrary, readSelectableApks } from './apk-library'

vi.mock('../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../request', () => ({ emptyRequest: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))

const actor = {
  ownerUserId: 'owner 1',
  quotas: defaultUserQuota,
  permissions: { 'apks:review': true },
  isPlatformAdmin: false
}

it('loads only the account-scoped catalog for a device operator', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({ ...actor, permissions: { 'applications:update-apk': true } })
  vi.mocked(emptyRequest).mockResolvedValue([{ id: 'own-upload' }])
  expect(await readSelectableApks(null)).toEqual([{ id: 'own-upload' }])
  expect(emptyRequest).toHaveBeenCalledExactlyOnceWith('/apk-uploads/choices?ownerUserId=owner+1', expect.anything())
  await expect(loadApkLibrary()).rejects.toMatchObject({ status: 403 })
})

it('preserves review-only access without exposing a selectable catalog', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValue(actor)
  vi.mocked(emptyRequest).mockResolvedValue([{ sha256: 'private', sizeBytes: 120, rules: [] }])
  await expect(loadApkLibrary()).resolves.toMatchObject({ canBlock: false, canDelete: false })
  expect(emptyRequest).toHaveBeenCalledExactlyOnceWith('/apk-uploads/library', expect.anything())
  await expect(readSelectableApks(null)).rejects.toMatchObject({ status: 403 })
})

it('serves private raster artwork only for a selectable APK', async () => {
  const id = '7769ddc9-adcf-44fe-b695-f66b4cc87ffb'
  const icon = () => getIcon(new Request('https://localhost'), { params: Promise.resolve({ id }) })
  vi.mocked(getCurrentUserContext).mockResolvedValue({ ...actor, permissions: { 'applications:create': true } })
  vi.mocked(emptyRequest).mockResolvedValue({ extractedIconDataUrl: 'data:image/png;base64,AQID' })
  const response = await icon()
  expect(emptyRequest).toHaveBeenCalledExactlyOnceWith(
    `/apk-uploads/selection/${id}?ownerUserId=owner+1`,
    expect.anything()
  )
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  expect(response.headers.get('Content-Type')).toBe('image/png')
  expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3])
  vi.mocked(emptyRequest).mockResolvedValue({ extractedIconDataUrl: 'data:image/svg+xml;base64,AQID' })
  expect((await icon()).status).toBe(404)
  vi.mocked(getCurrentUserContext).mockResolvedValue(actor)
  vi.mocked(emptyRequest).mockClear()
  expect((await icon()).status).toBe(404)
  expect(emptyRequest).not.toHaveBeenCalled()
})

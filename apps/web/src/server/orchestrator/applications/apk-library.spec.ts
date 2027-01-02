import { expect, it, vi } from 'vitest'
import { GET as getIcon } from '@/app/api/bff/apks/[id]/icon/route'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../current-user'
import { emptyRequest, jsonRequest } from '../request'
import { findSelectableApkBySha256, loadApkLibrary, mutateApkLibrary, readSelectableApks } from './apk-library'

vi.mock('../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../request', () => ({ emptyRequest: vi.fn(), jsonRequest: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))

const actor = {
  ownerUserId: 'owner 1',
  groupIds: [],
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

it('selects the APK with a hash among the APKs the creator can choose, in one request', async () => {
  const sha256 = 'ab'.repeat(32)
  const id = '7769ddc9-adcf-44fe-b695-f66b4cc87ffb'
  vi.mocked(getCurrentUserContext).mockResolvedValue({ ...actor, permissions: { 'applications:create': true } })
  vi.mocked(emptyRequest).mockReset()
  vi.mocked(emptyRequest)
    .mockResolvedValueOnce([
      { id: 'other', sha256: 'cd'.repeat(32) },
      { id, sha256: sha256.toUpperCase() }
    ])
    .mockResolvedValueOnce({ id, sha256 })
  await expect(findSelectableApkBySha256(sha256)).resolves.toEqual({ id, sha256 })
  expect(vi.mocked(emptyRequest).mock.calls.map(([path]) => path)).toEqual([
    '/apk-uploads/choices?ownerUserId=owner+1',
    `/apk-uploads/selection/${id}?ownerUserId=owner+1`
  ])

  vi.mocked(emptyRequest).mockReset().mockResolvedValueOnce([])
  await expect(findSelectableApkBySha256(sha256)).resolves.toBeNull()
  await expect(findSelectableApkBySha256('not-a-hash')).rejects.toMatchObject({ status: 400 })
  vi.mocked(getCurrentUserContext).mockResolvedValue(actor)
  await expect(findSelectableApkBySha256(sha256)).rejects.toMatchObject({ status: 403 })
})

it('sends a library change with its reason trimmed and refuses an empty id', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ...actor,
    permissions: { 'apks:review': true, 'apks:block': true }
  })
  vi.mocked(jsonRequest).mockResolvedValue({ changed: ['package:com.example.app'], skipped: [], bytesFreed: 0 })
  const block = { action: 'block', ids: ['package:com.example.app'], scope: 'package', reason: 'Outdated' }
  await mutateApkLibrary(() => Promise.resolve({ ...block, reason: ' Outdated ' }))
  expect(jsonRequest).toHaveBeenCalledExactlyOnceWith('/apk-uploads/library', 'POST', block, expect.anything())

  for (const ids of [[''], []])
    await expect(mutateApkLibrary(() => Promise.resolve({ ...block, ids }))).rejects.toMatchObject({ status: 400 })
  expect(jsonRequest).toHaveBeenCalledOnce()
})

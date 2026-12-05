import { expect, it, vi } from 'vitest'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../current-user'
import { emptyRequest } from '../request'
import { loadApkLibrary } from './apk-library'

vi.mock('../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../request', () => ({ emptyRequest: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))

const actor = {
  ownerUserId: 'owner 1',
  quotas: defaultUserQuota,
  permissions: { 'apks:review': true },
  isPlatformAdmin: false
}

it('links only ready files in the creator’s selectable catalog to a specific upload', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ...actor,
    permissions: { ...actor.permissions, 'applications:create': true }
  })
  const ready = { sha256: 'available', sizeBytes: 120, rules: [] }
  vi.mocked(emptyRequest)
    .mockResolvedValueOnce([
      ready,
      { ...ready, sha256: 'foreign' },
      { ...ready, sizeBytes: null },
      { ...ready, rules: [{ scope: 'sha256' }] }
    ])
    .mockResolvedValueOnce([{ id: 'my-upload', sha256: ready.sha256 }])
  const data = await loadApkLibrary()
  expect(emptyRequest).toHaveBeenCalledWith('/apk-uploads/choices?ownerUserId=owner+1')
  expect(data.entries.map(row => row.selectableUploadId)).toEqual(['my-upload', undefined, undefined, undefined])
})

it('preserves review-only access without loading upload choices', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValue(actor)
  vi.mocked(emptyRequest).mockResolvedValue([{ sha256: 'private', sizeBytes: 120, rules: [] }])
  const data = await loadApkLibrary()
  expect(emptyRequest).toHaveBeenCalledExactlyOnceWith('/apk-uploads/library')
  expect(data.entries[0].selectableUploadId).toBeUndefined()
})

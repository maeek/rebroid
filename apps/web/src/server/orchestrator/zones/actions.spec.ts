import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { forbiddenError } from '@/server/auth/permission-errors'
import { readUsersFile } from '@/server/auth/user-store'
import { requireFeature } from '../features'
import { readHosts } from '../virtual-machines/reads'
import { createZoneAction, deleteZoneAction, placeInZonesAction, updateZoneAction } from './actions'
import { readZones } from './reads'
import type { Zone } from '@/shared/contracts/zones'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/acting-admin', () => ({ requireActingAdmin: vi.fn() }))
vi.mock('@/server/auth/user-store', () => ({ readUsersFile: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))
vi.mock('../virtual-machines/reads', () => ({ readHosts: vi.fn() }))

const id = '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d01'
const agent = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d'
const zone: Zone = {
  id,
  name: 'Lab',
  enabled: true,
  hostIds: [agent],
  everyone: false,
  userIds: ['anna', 'deleted'],
  groupIds: ['testers']
}
const fetchMock = vi.fn()
const calls = () =>
  (fetchMock.mock.calls as [string, RequestInit][])
    .filter(([, init]) => (init.method ?? 'GET') !== 'GET')
    .map(([url, init]) => `${init.method} ${new URL(url).pathname}`)

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    const list = !init.method || init.method === 'GET' || url.includes('/members/')
    return Response.json(list ? [zone] : zone)
  })
  vi.mocked(requireActingAdmin).mockResolvedValue({ id: 'admin-1', name: 'Alex', username: 'alex' } as never)
  vi.mocked(readUsersFile).mockResolvedValue({ users: [{ id: 'anna' }], groups: [{ id: 'testers' }] } as never)
  vi.mocked(readHosts).mockResolvedValue([{ id: agent, name: 'lab-1' }] as never)
})

it('leaves out the accounts that are gone', async () => {
  expect(await readZones()).toMatchObject([{ userIds: ['anna'], groupIds: ['testers'] }])
})

it.each([
  ['an administrator', () => vi.mocked(requireActingAdmin).mockRejectedValue(forbiddenError('No.'))],
  ['agents to be on', () => vi.mocked(requireFeature).mockRejectedValue(new Error('off'))]
])('takes %s for every change', async (_what, refuse) => {
  refuse()
  for (const change of [
    createZoneAction({ name: 'Lab' }),
    updateZoneAction({ id, enabled: false }),
    deleteZoneAction(id),
    placeInZonesAction({ kind: 'users', memberId: 'anna', zoneIds: [id] })
  ])
    expect(await change).toMatchObject({ ok: false })
  expect(fetchMock).not.toHaveBeenCalled()
  expect(recordAuditEvent).not.toHaveBeenCalled()
})

it.each([
  ['account', { userIds: ['deleted'] }],
  ['group', { groupIds: ['gone'] }],
  ['agent', { hostIds: [id] }]
])('refuses an unknown %s before the orchestrator is asked', async (_what, members) => {
  const refused = { ok: false, error: { code: 'validation', messageKey: 'errors.zones.memberMissing' } }
  expect(await createZoneAction({ name: 'Lab', ...members })).toMatchObject(refused)
  expect(await updateZoneAction({ id, ...members })).toMatchObject(refused)
  expect(calls()).toEqual([])
})

it('knows the server of Rebroid as an agent, also when no list has it', async () => {
  expect(await updateZoneAction({ id, hostIds: ['local', agent] })).toMatchObject({ ok: true })
})

it('records each change with what the zone gives afterwards', async () => {
  await createZoneAction({ name: 'Lab' })
  await updateZoneAction({ id, enabled: true })
  await placeInZonesAction({ kind: 'groups', memberId: 'testers', zoneIds: [id] })
  await deleteZoneAction(id)
  expect(calls()).toEqual([
    'POST /api/v1/zones',
    `PATCH /api/v1/zones/${id}`,
    'PUT /api/v1/zones/members/groups/testers',
    `DELETE /api/v1/zones/${id}`
  ])
  expect(vi.mocked(recordAuditEvent).mock.calls.map(([{ action, details }]) => [action, details])).toEqual([
    ['zone.create', expect.objectContaining({ enabled: true, hostIds: [agent] })],
    ['zone.update', expect.objectContaining({ groupIds: ['testers'] })],
    ['zone.assign', { kind: 'groups', zones: ['Lab'] }],
    ['zone.delete', undefined]
  ])
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as getApplicationLogsRoute } from '@/app/api/bff/devices/[id]/runtime/logs/route'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { applicationPreview } from '@/shared/testing/application-preview'
import { accountContext } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../current-user'
import { updateNetworkPolicyAction } from './actions/configuration/network-policy-actions'
import { requestApplicationStartAction, requestApplicationDeletionAction } from './actions/lifecycle/lifecycle-actions'
import { deleteApplicationRuntimeFileAction, deleteApplicationRuntimeFilesAction } from './actions/runtime/file-actions'
import { createApplicationVirtualDisplayAction, recordViewerActivityAction } from './actions/runtime/viewer-actions'
import { orchestratorAppLifecycleClient } from './lifecycle-client'
import type { UpdateNetworkPolicyInput } from '@/shared/contracts/application'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/persistence/web-maintenance-repository', () => ({ hasPendingViewerRevocation: vi.fn(() => false) }))
vi.mock('../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/observability/request-id', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/observability/request-id')>()),
  getRequestId: () => Promise.resolve('request-1')
}))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))
vi.mock('../shared', () => ({ revalidateApplicationDetail: vi.fn(), revalidateApplicationList: vi.fn() }))

const appId = '3efe13c4-d805-42f9-a583-c6c6f6815b62'
const otherAppId = '715145a8-936a-4db3-a825-f50efedceddf'
const fetchUpstream = vi.fn<typeof fetch>()

/** Reads logs the way the browser does, through the device log route. */
const readLogs = async (source: string, tail?: number) => {
  const query = new URLSearchParams({ source, ...(tail === undefined ? {} : { tail: String(tail) }) })
  const response = await getApplicationLogsRoute(
    new Request(`https://localhost/api/bff/devices/${appId}/runtime/logs?${query.toString()}`),
    { params: Promise.resolve({ id: appId }) }
  )
  return response.json() as Promise<unknown>
}

describe('application action URL selectors', () => {
  beforeEach(() => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(
      accountContext({
        ownerUserId: 'owner-1',
        permissions: {
          'applications:view-logs': true,
          'applications:configure-egress': true,
          'applications:transfer-files': true,
          'applications:manage-files': true
        },
        quotas: { maxSessionSeconds: 3600 }
      })
    )
    fetchUpstream.mockImplementation(input => {
      const path = new URL(input instanceof Request ? input.url : input).pathname
      const log = (output: string) => ({ source: 'container', collectedAt: '2026-11-07T10:00:00Z', output })
      if (path.endsWith('/logs/container')) return Promise.resolve(Response.json(log('Owned application log')))
      if (path.endsWith('/logs/orchestrator')) return Promise.resolve(Response.json(log('Other owner log')))
      if (path.endsWith('/viewer-runtime'))
        return Promise.resolve(
          Response.json({ deviceId: appId, kind: 'managed', ownerUserId: 'owner-1', runtimeId: 'runtime-1' })
        )
      if (path.endsWith('/viewer/activity'))
        return Promise.resolve(Response.json({ id: appId, lastScrcpyActivityAt: '2026-11-07T10:00:00Z' }))
      return Promise.resolve(Response.json({ ...applicationPreview, id: appId, ownerUserId: 'owner-1' }))
    })
    vi.stubGlobal('fetch', fetchUpstream)
    vi.stubEnv('ORCHESTRATOR_API_URL', 'http://orchestrator.test')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('checks operation permissions before looking up the device, its runtime or files', async () => {
    const actor = await getCurrentUserContext()
    vi.mocked(getCurrentUserContext).mockResolvedValue({ ...actor, permissions: {} })
    await expect(readLogs('container')).resolves.toMatchObject({
      ok: false,
      error: { status: 403 }
    })
    await expect(createApplicationVirtualDisplayAction(appId)).rejects.toMatchObject({ status: 403 })
    for (const result of [
      await requestApplicationDeletionAction(appId),
      await requestApplicationStartAction(appId),
      await deleteApplicationRuntimeFileAction(appId, '/data/example.txt'),
      await updateNetworkPolicyAction(appId, {})
    ])
      expect(result).toMatchObject({ ok: false, error: { status: 403 } })
    expect(fetchUpstream).not.toHaveBeenCalled()
  })

  it('posts viewer activity with the authenticated account and no full application read', async () => {
    const runtimeKey = 'a'.repeat(64)
    await expect(recordViewerActivityAction(appId, runtimeKey)).resolves.toMatchObject({ ok: true })
    expect(fetchUpstream).toHaveBeenCalledExactlyOnceWith(
      `http://orchestrator.test/api/v1/devices/${appId}/viewer/activity`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ ownerUserId: 'owner-1', runtimeKey })
      })
    )
  })

  it('withholds viewer activity during account revocation or for a malformed runtime key', async () => {
    await expect(recordViewerActivityAction(appId, 'invalid')).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    vi.mocked(hasPendingViewerRevocation).mockReturnValueOnce(true)
    await expect(recordViewerActivityAction(appId, 'a'.repeat(64))).resolves.toMatchObject({
      ok: false,
      error: { code: 'upstream_unavailable', status: 503 }
    })
    expect(fetchUpstream).not.toHaveBeenCalled()
  })

  it('rejects a log source that would change the application in the upstream URL', async () => {
    const source = `../../../${otherAppId}/runtime/logs/orchestrator`

    await expect(readLogs(source)).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation', fieldErrors: { source: [expect.any(String)] } }
    })
    expect(fetchUpstream).not.toHaveBeenCalled()
  })

  it('routes a supported log request to the authorized application', async () => {
    await expect(readLogs('container', 15)).resolves.toMatchObject({
      ok: true,
      data: { output: 'Owned application log' }
    })
    expect(fetchUpstream).toHaveBeenLastCalledWith(
      `http://orchestrator.test/api/v1/devices/${appId}/runtime/logs/container?tail=15`,
      expect.anything()
    )
  })

  it('returns a safe failure when ADB logcat is unavailable during managed startup', async () => {
    fetchUpstream.mockResolvedValueOnce(
      Response.json({ deviceId: appId, kind: 'managed', ownerUserId: 'owner-1', runtimeId: 'runtime-1' })
    )
    fetchUpstream.mockResolvedValueOnce(Response.json({ message: 'private sidecar command' }, { status: 409 }))
    const result = await readLogs('adb')
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'conflict',
        status: 409,
        message: 'Could not read ADB logcat. Check the managed display service and retry.'
      }
    })
    expect(JSON.stringify(result)).not.toContain('private sidecar command')
  })

  it.each([
    [
      'a network policy update',
      () => updateNetworkPolicyAction(`${appId}#`, { inactivityTimeoutSeconds: -1 } as UpdateNetworkPolicyInput)
    ],
    ['runtime file deletion', () => deleteApplicationRuntimeFileAction(`${appId}#`, '/data/example.txt')]
  ] as const)('rejects %s with a fragment in the application ID', async (_action, run) => {
    await expect(run()).resolves.toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(fetchUpstream).not.toHaveBeenCalled()
  })

  it('deletes several device files, refusing a path outside the device storage on its own', async () => {
    const isDelete = (init?: RequestInit) => init?.method === 'DELETE'
    const answer = fetchUpstream.getMockImplementation()!
    fetchUpstream.mockImplementation((input, init) =>
      isDelete(init)
        ? Promise.resolve(Response.json({ deleted: true, path: '/data/a.txt', type: 'file' }))
        : answer(input, init)
    )
    await expect(deleteApplicationRuntimeFilesAction(appId, ['/data/a.txt', '/etc/hosts'])).resolves.toMatchObject({
      ok: true,
      data: [
        { ok: true, data: { path: '/data/a.txt' } },
        { ok: false, error: { code: 'validation' } }
      ]
    })
    expect(fetchUpstream.mock.calls.filter(([, init]) => isDelete(init))).toHaveLength(1)
  })

  it('rejects settings outside the network policy contract for a valid application ID', async () => {
    const input = { networkPolicyEnabled: false, inactivityTimeoutSeconds: -1 }

    await expect(updateNetworkPolicyAction(appId, input)).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(fetchUpstream.mock.calls.every(([, init]) => init?.method !== 'PATCH')).toBe(true)
  })

  it('keeps a saved profile name containing URL punctuation in one path segment', async () => {
    fetchUpstream.mockResolvedValueOnce(
      Response.json({
        id: appId,
        name: 'Inventory worker',
        status: 'stopped',
        lifecycleStage: 'stopped',
        message: null
      })
    )

    await orchestratorAppLifecycleClient.deleteSavedProfile(appId, 'profile #?')

    expect(fetchUpstream).toHaveBeenCalledWith(
      `http://orchestrator.test/api/v1/devices/${appId}/lifecycle/profiles/profile%20%23%3F`,
      expect.anything()
    )
  })

  it('rejects a saved profile name that would collapse to a parent URL', () => {
    expect(() => orchestratorAppLifecycleClient.deleteSavedProfile(appId, '..')).toThrow('Invalid resource identifier.')
    expect(fetchUpstream).not.toHaveBeenCalled()
  })
})

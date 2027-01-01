import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, POST } from '@/app/api/mcp/transfers/[ticket]/route'
import { recordAuditEvent } from '@/server/audit/events'
import { issueApiToken, revokeApiToken } from '@/server/auth/api-tokens'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { changeOwnAssistantLimits } from '@/server/persistence/own-assistant-limits-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { applicationPreview } from '@/shared/testing/application-preview'
import { previewFeature } from '@/shared/testing/preview-features'
import { features, usePublicMachineApi } from '@/test/public-machine-api'
import { config } from '../../proxy'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), revalidateTag: vi.fn() }))
vi.mock('next/server', async original => ({ ...(await original<object>()), connection: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))

const id = '977a921e-afc2-42d2-b616-bdd688739212'
const apk = {
  id: '24cf9868-73dd-470b-bcd3-7ccd0a4ad7a9',
  displayName: 'Notes',
  originalName: 'notes.apk',
  packageName: 'org.notes',
  sha256: 'a'.repeat(64),
  sizeBytes: 3,
  isShared: false,
  ownerUserId: 'admin',
  extractedIconDataUrl: null,
  googlePlayServices: { verdict: 'not_detected', evidence: [], analysisVersion: 1 },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
}
const assistant: ApiTokenScope[] = ['machines:control', 'apks:write', 'apps:read', 'apps:write']

describe('the addresses for one file', () => {
  const api = usePublicMachineApi()

  const addressFor = async (path: string, body?: unknown, scopes = assistant) => {
    const answer = await api.send(api.tokenFor(scopes), 'POST', path, body)
    expect(answer.status).toBe(201)
    return (answer.body as { url: string }).url
  }
  const use = (url: string, { method = 'POST', headers = {}, viaEdge = false } = {}) => {
    const secret = url.split('/').at(-1)!
    const form = new FormData()
    form.append('apk', new File(['apk'], 'notes.apk'))
    const request = new Request('https://rebroid.test' + url, {
      method,
      headers: { ...headers, ...(viaEdge && { 'x-rebroid-transfer-ticket': secret }) },
      ...(method === 'POST' && { body: form })
    })
    const handle = method === 'POST' ? POST : GET
    return handle(request, { params: Promise.resolve({ ticket: viaEdge ? 'use' : secret }) })
  }
  const uploads = () => api.changes.filter(({ path }) => path === 'POST /apk-uploads').length
  const block = (rule: AssistantRuleId) =>
    writeAccessRules({
      ...defaultAccessRules,
      assistantRules: { ...defaultAccessRules.assistantRules, [rule]: false }
    })

  beforeEach(() => {
    vi.mocked(recordAuditEvent).mockClear()
    api.answers['GET /features'] = {
      ...features,
      features: [...features.features, previewFeature('feature.android', 'automations')]
    }
    api.answers['POST /apk-uploads'] = apk
    api.answers[`GET /devices/${id}`] = { ...applicationPreview, id, ownerUserId: 'admin' }
    api.answers[`GET /devices/${id}/runtime/data-files/download`] = {
      name: 'zażółć.txt',
      mimeType: 'application/octet-stream',
      dataUrl: `data:application/octet-stream;base64,${Buffer.from('secret plans').toString('base64')}`
    }
  })

  it('takes one APK, once, also when two requests come together', async () => {
    const url = await addressFor('/apks/upload-addresses')
    expect(url).toMatch(/^\/api\/mcp\/transfers\/[A-Za-z0-9_-]{43}$/)
    const [first, second] = await Promise.all([use(url), use(url)])
    expect([first.status, second.status]).toEqual([201, 404])
    expect(await first.json()).toMatchObject({ id: apk.id, packageName: 'org.notes' })
    expect((await use(url)).status).toBe(404)
    expect(uploads()).toBe(1)
  })

  it('keeps the address out of the audit log', async () => {
    const url = await addressFor('/apks/upload-addresses')
    expect((await use(url, { viaEdge: true })).status).toBe(201)
    const entries = vi.mocked(recordAuditEvent).mock.calls.map(([entry]) => entry)
    expect(entries.map(({ action }) => action)).toEqual(
      expect.arrayContaining(['api.transfer.create', 'api.transfer.use', 'apk.upload'])
    )
    expect(JSON.stringify(entries)).not.toContain(url.split('/').at(-1))
  })

  it('asks again whether the token and the rules still allow it', async () => {
    const { token, credential } = issueApiToken(api.identity, { name: 'token', scopes: assistant, expiryDays: 7 })
    const { body } = await api.send(credential, 'POST', '/apks/upload-addresses')
    revokeApiToken(api.identity, token.id)
    expect((await use((body as { url: string }).url)).status).toBe(401)

    const url = await addressFor('/apks/upload-addresses')
    block('apk.upload')
    const refused = await use(url)
    expect(refused.status).toBe(403)
    expect(await refused.text()).toContain('apk.upload')

    writeAccessRules(defaultAccessRules)
    const later = await addressFor('/apks/upload-addresses')
    changeOwnAssistantLimits('admin', { assistantRules: { 'apk.upload': false } })
    expect(await (await use(later)).text()).toContain('Your own limits')
    expect(uploads()).toBe(0)
  })

  it('gives out a file only for a token that controls machines or has the scope for files', async () => {
    const path = `/apps/${id}/file-download-addresses`
    const body = { path: '/data/media/0/plans.txt' }
    const older: ApiTokenScope[] = ['apps:read', 'apps:write']
    expect((await api.send(api.tokenFor(older), 'POST', path, body)).status).toBe(403)
    const url = await addressFor(path, body, [...older, 'apps:files'])
    expect((await use(url, { method: 'GET' })).status).toBe(200)
  })

  it('refuses browsers and other methods without ending the address', async () => {
    const url = await addressFor('/apks/upload-addresses')
    expect((await use(url, { headers: { origin: 'https://rebroid.test' } })).status).toBe(403)
    expect((await use(url, { headers: { cookie: 'session=value' } })).status).toBe(403)
    expect((await use(url, { method: 'GET' })).status).toBe(405)
    expect((await use(url)).status).toBe(201)
  })

  it('ends after ten minutes', async () => {
    const url = await addressFor('/apks/upload-addresses')
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10 * 60_000 })
    try {
      expect((await use(url)).status).toBe(404)
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens only so many for one token', async () => {
    const credential = api.tokenFor(assistant)
    const ask = () => api.send(credential, 'POST', '/apks/upload-addresses')
    for (let opened = 0; opened < 10; opened++) expect((await ask()).status).toBe(201)
    expect((await ask()).status).toBe(429)
  })

  it('gives out the file as an attachment', async () => {
    const url = await addressFor(`/apps/${id}/file-download-addresses`, { path: '/data/media/0/plans.txt' })
    const answer = await use(url, { method: 'GET' })
    expect(answer.headers.get('content-disposition')).toMatch(/^attachment; /)
    expect(answer.headers.get('cache-control')).toBe('no-store')
    expect(await answer.text()).toBe('secret plans')
  })

  it('needs the rule for deleting files to replace one, and no path leaves the data of the device', async () => {
    const path = `/apps/${id}/file-upload-addresses`
    const ask = (body: object) => api.send(api.tokenFor(assistant), 'POST', path, body)
    block('android.deleteFiles')
    expect((await ask({ path: '/data/media/0', overwrite: false })).status).toBe(201)
    expect((await ask({ path: '/data/media/0', overwrite: true })).status).toBe(403)
    expect((await ask({ path: '/data/../system', overwrite: false })).status).toBe(400)
  })

  it('is not buffered by the proxy of the console', () => {
    expect(unstable_doesMiddlewareMatch({ config, url: `/api/mcp/transfers/${'a'.repeat(43)}` })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: '/api/mcp' })).toBe(true)
  })
})

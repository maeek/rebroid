import { beforeEach, describe, expect, it, vi } from 'vitest'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { saveWebSettings } from '@/server/web-settings/store'
import { apiTokenScopes } from '@/shared/contracts/api-token'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { rulesOfPreset } from '@/shared/model/settings/assistant-rules'
import { previewFeature } from '@/shared/testing/preview-features'
import { features, usePublicMachineApi } from '@/test/public-machine-api'
import { platformOperations } from './platform'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const everything = { ...defaultAccessRules, assistantRules: rulesOfPreset('everything') }
const scriptScopes = apiTokenScopes.filter(scope => !scope.startsWith('machines:'))

describe('the administration of Rebroid through the public API', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api

  beforeEach(() => writeAccessRules(everything))

  it('leaves the scopes of older tokens with what they had', () => {
    const open = platformOperations.filter(({ scope, besides }) => scope.startsWith('platform:') && !besides)
    expect([...new Set(open.map(({ path }) => path.split('/')[2]))].toSorted()).toEqual([
      'ai-providers',
      'features',
      'maintenance',
      'settings'
    ])
  })

  it('never lets an assistant turn itself on again', async () => {
    const manifest = (on: boolean) => ({
      ...features,
      features: [
        ...features.features,
        {
          ...previewFeature('feature.mcp', 'automations'),
          enabled: on,
          effective: on,
          dependencies: ['feature.workflows']
        }
      ]
    })
    const change = (key: string, enabled: boolean) => ({ revision: 1, changes: [{ key, enabled }] })
    const assistant = tokenFor(apiTokenScopes)
    api.answers['PATCH /features'] = manifest(false)
    api.answers['GET /features'] = manifest(true)
    expect((await send(assistant, 'PATCH', '/platform/features', change('feature.mcp', false))).status).toBe(200)

    api.answers['GET /features'] = manifest(false)
    for (const key of ['feature.mcp', 'feature.workflows'])
      expect((await send(assistant, 'PATCH', '/platform/features', change(key, true))).status).toBe(403)
    expect((await send(assistant, 'PATCH', '/platform/features', change('feature.docker', true))).status).toBe(200)
    expect(
      (await send(tokenFor(scriptScopes), 'PATCH', '/platform/features', change('feature.mcp', true))).status
    ).toBe(200)
  })

  it('never lets an assistant shorten the audit log or passwords', async () => {
    await saveWebSettings({ auditRetentionDays: 90, passwordMinimumLength: 12 })
    const assistant = tokenFor(apiTokenScopes)
    for (const body of [{ auditRetentionDays: 30 }, { passwordMinimumLength: 8 }])
      expect((await send(assistant, 'PATCH', '/platform/settings', body)).status).toBe(403)
    expect(await send(assistant, 'PATCH', '/platform/settings', { auditRetentionDays: 180 })).toMatchObject({
      status: 200,
      body: { auditRetentionDays: 180, passwordMinimumLength: 12 }
    })
    expect((await send(tokenFor(scriptScopes), 'PATCH', '/platform/settings', { auditRetentionDays: 30 })).status).toBe(
      200
    )
  })

  it('restarts a VPN container for an assistant only with the rule for containers', async () => {
    api.answers['GET /features'] = {
      ...features,
      features: [...features.features, previewFeature('feature.egress-gateways', 'network-policy')]
    }
    api.answers['POST /egress-gateways/gw-1/attach'] = Response.json(
      { message: 'Docker refused the network.', code: 'conflict', restartRequired: true },
      { status: 409 }
    )
    writeAccessRules({ ...everything, assistantRules: { ...everything.assistantRules, 'docker.power': false } })
    const attach = (restart: boolean) =>
      send(tokenFor(apiTokenScopes), 'POST', '/egress-gateways/gw-1/attach', { restart })
    expect(await attach(true)).toMatchObject({
      status: 403,
      body: { error: { message: expect.stringContaining('docker.power') } }
    })
    expect(api.changes).toEqual([])
    expect(await attach(false)).toMatchObject({ status: 200, body: { status: 'restart-needed' } })
  })

  it('refuses a gateway action in words while the feature is off', async () => {
    const answer = await send(tokenFor(scriptScopes), 'POST', '/egress-gateways/gw-1/test')
    expect(answer).toMatchObject({ status: 404, body: { error: { message: 'Feature unavailable.' } } })
  })

  it('keeps the address of a destination for alerts when a change names none, and never answers it', async () => {
    const saved = {
      id: 'phone',
      name: 'Phone',
      type: 'ntfy',
      enabled: true,
      openToAll: false,
      server: 'ntfy.example.com',
      lastSentAt: null,
      problem: null,
      createdAt: '2026-01-01T00:00:00.000Z'
    }
    api.answers['GET /platform/alerts/destinations'] = { destinations: [saved] }
    api.answers['PUT /platform/alerts/destinations/phone'] = { ...saved, enabled: false, topic: 'secret-topic' }
    const answer = await send(tokenFor(scriptScopes), 'PATCH', '/platform/alerts/destinations/phone', {
      enabled: false
    })
    expect(answer).toMatchObject({ status: 200, body: { enabled: false } })
    expect(JSON.stringify(answer.body)).not.toContain('secret-topic')
    expect(api.changes).toEqual([
      { path: 'PUT /platform/alerts/destinations/phone', body: { name: 'Phone', enabled: false } }
    ])
  })

  it('tells the last lines of a job, and how many it left out', async () => {
    const id = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
    const at = '2026-01-01T00:00:00.000Z'
    api.answers[`GET /platform/jobs/${id}`] = {
      id,
      kind: 'backup',
      state: 'running',
      subject: null,
      hostId: null,
      hostName: null,
      taskName: null,
      startedByUserId: 'admin',
      done: 1,
      total: null,
      latest: 'two',
      facts: {},
      error: null,
      startedAt: at,
      endedAt: null,
      lines: ['one', 'two'].map(text => ({ at, level: 'info', text })),
      linesLeftOut: 3
    }
    expect(
      await send(tokenFor(['platform:read', 'platform:manage']), 'GET', `/platform/jobs/${id}?lines=1`)
    ).toMatchObject({
      status: 200,
      body: { startedBy: { id: 'admin', name: 'Admin' }, lines: [{ text: 'two' }], linesLeftOut: 4 }
    })
  })

  it('refuses a name that is not one of a backup', async () => {
    const script = tokenFor(scriptScopes)
    expect((await send(script, 'DELETE', '/platform/backups/keyring.json')).status).toBe(400)
    const fileName = 'rebroid-backup-20260101T000000Z.zip'
    api.answers[`DELETE /backups/files/${fileName}`] = new Response(null, { status: 204 })
    expect(await send(script, 'DELETE', `/platform/backups/${fileName}`)).toMatchObject({
      status: 200,
      body: { fileName }
    })
  })

  it('reads the health of a service without its details', async () => {
    const service = { ok: true, status: 'healthy', message: 'Running', details: { endpoint: 'http://private' } }
    const names = ['orchestrator', 'docker', 'runtime', 'display', 'firewall', 'ocr']
    api.answers['GET /diagnostics/summary'] = {
      ok: true,
      ...Object.fromEntries(names.slice(1).map(name => [name, true])),
      services: { ...Object.fromEntries(names.map(name => [name, service])), libvirt: { lab: service } }
    }
    const answer = await send(tokenFor(['platform:read', 'platform:manage']), 'GET', '/platform/health')
    expect(answer).toMatchObject({ status: 200, body: { services: { libvirt: { lab: { status: 'healthy' } } } } })
    expect(JSON.stringify(answer.body)).not.toContain('private')
  })
})

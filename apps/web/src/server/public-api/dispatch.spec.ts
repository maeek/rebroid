import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, POST } from '@/app/api/public/v1/[...segments]/route'
import { issueApiToken, revokeApiToken } from '@/server/auth/api-tokens'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { completeTestAdministratorSetup } from '@/test/test-administrator'
import { publicApiDocument } from './openapi'
import { publicOperations } from './registry'

const call = (path: string, credential?: string, body?: unknown, cookie?: string) => {
  const request = new Request('https://rebroid.test/api/public/v1/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
      ...(credential && { authorization: 'Bearer ' + credential }),
      ...(cookie && { cookie })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
  return (body === undefined ? GET : POST)(request, { params: Promise.resolve({ segments: path.split('/') }) })
}
describe('public API HTTP contract', () => {
  let directory: string
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-public-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
    vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
  })
  afterEach(async () => {
    resetDatabaseForTests()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await rm(directory, { force: true, recursive: true })
  })

  it('uses a scoped bearer on the real directory route and honors revocation', async () => {
    const { identity } = await completeTestAdministratorSetup()
    const { token, credential } = issueApiToken(identity, {
      name: 'directory reader',
      scopes: ['users:read'],
      expiryDays: 7
    })
    expect((await call('users', undefined, undefined, 'session=valid')).status).toBe(401)
    const result = await call('users', credential)
    expect(result.status).toBe(200)
    expect(result.headers.get('cache-control')).toBe('no-store')
    const users: unknown = await result.json()
    expect(users).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'admin' })]))
    expect(JSON.stringify(users)).not.toMatch(/passwordHash|mfaSecretEncrypted/)
    expect((await call('groups', credential)).status).toBe(403)
    expect((await call('users', credential, undefined, 'session=other')).status).toBe(403)
    revokeApiToken(identity, token.id)
    const revoked = await call('users', credential)
    expect(revoked.status).toBe(401)
    expect(revoked.headers.has('www-authenticate')).toBe(true)
  })

  it('rejects undeclared identity fields before workflow dispatch', async () => {
    const { identity } = await completeTestAdministratorSetup()
    const { credential } = issueApiToken(identity, { name: 'run', scopes: ['runs:start'], expiryDays: 7 })
    const response = await call('workflows/example/runs', credential, {
      targetDeviceId: '977a921e-afc2-42d2-b616-bdd688739212',
      ownerUserId: 'somebody-else',
      inputs: { password: 'sample-private-value' }
    })
    expect(response.status).toBe(400)
    expect(await response.text()).not.toContain('sample-private-value')
    expect((await call('runtime/networks', credential)).status).toBe(404)
  })

  it('authorizes a managed target and returns a pollable run receipt', async () => {
    const { identity } = await completeTestAdministratorSetup()
    const { credential, token } = issueApiToken(identity, { name: 'runner', scopes: ['runs:start'], expiryDays: 7 })
    const targetDeviceId = '977a921e-afc2-42d2-b616-bdd688739212'
    const runId = '596f2516-d545-4083-aeb6-75ddbb9520a4'
    const admission: unknown[] = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      const path = new URL(url).pathname
      let result: unknown
      if (path.endsWith('/api-runs')) {
        expect(new Headers(init.headers).has('authorization')).toBe(false)
        if (typeof init.body !== 'string') throw new Error('Expected a JSON body')
        const body = JSON.parse(init.body) as { inputRevision?: number }
        if (body.inputRevision !== 7)
          return Promise.resolve(
            Response.json({ code: 'workflow_inputs_changed', message: 'private upstream detail' }, { status: 409 })
          )
        admission.push(body)
        result = { id: runId }
      } else if (path.endsWith('/commands')) result = []
      else if (path.endsWith('/automations/saved'))
        result = {
          id: 'saved',
          ownerUserId: 'admin',
          name: 'Saved workflow',
          description: null,
          tags: [],
          definition: {
            apiVersion: 'rebroid.io/automation/v3',
            kind: 'Workflow',
            metadata: { name: 'Setup' },
            spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] }
          },
          yaml: '',
          machineInputs: [{ key: 'machine', type: 'android' }],
          lastRunAt: null,
          lastRunId: null,
          lastStatus: 'never_run',
          lastError: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z'
        }
      else result = { deviceId: targetDeviceId, kind: 'managed', ownerUserId: 'admin', runtimeId: null }
      return Promise.resolve(Response.json(result))
    })
    for (const inputs of [
      { a: 'a', b: 'b' },
      { b: 'b', a: 'a' }
    ]) {
      const request = new Request('https://rebroid.test/api/public/v1/workflows/saved/runs', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + credential,
          'content-type': 'application/json',
          'idempotency-key': 'deploy-42'
        },
        body: JSON.stringify({ targetDeviceId, inputs, inputRevision: 7 })
      })
      const response = await POST(request, { params: Promise.resolve({ segments: ['workflows', 'saved', 'runs'] }) })
      expect(response.status).toBe(202)
      expect(response.headers.get('location')).toBe('/api/public/v1/runs/' + runId)
      expect(await response.json()).toEqual({ id: runId })
    }
    expect(admission[0]).toMatchObject({
      ownerUserId: 'admin',
      apiTokenId: token.id,
      inputRevision: 7,
      targetDeviceId
    })
    expect(admission[0]).toHaveProperty('deliveryKey', expect.stringMatching(/^[a-f0-9]{64}$/))
    expect(admission[0]).toHaveProperty('requestDigest', expect.stringMatching(/^[a-f0-9]{64}$/))
    expect(admission[1]).toEqual(admission[0])
    expect(JSON.stringify(admission)).not.toContain(credential)
    const stale = await call('workflows/saved/runs', credential, {
      targetDeviceId,
      inputs: { a: 'sample-pin' },
      inputRevision: 6
    })
    expect(stale.status).toBe(409)
    const staleBody = await stale.text()
    expect(staleBody).toContain('inputRevision')
    expect(staleBody).not.toMatch(/sample-pin|private upstream detail/)
  })

  it('accepts bodiless calls sent with the empty body stream Next gives route handlers', async () => {
    const { identity } = await completeTestAdministratorSetup()
    const { credential } = issueApiToken(identity, { name: 'cancel', scopes: ['runs:cancel'], expiryDays: 7 })
    const paths: string[] = []
    vi.stubGlobal('fetch', (url: string) => {
      paths.push(new URL(url).pathname)
      return Promise.resolve(Response.json({ code: 'not_found', message: 'private detail' }, { status: 404 }))
    })
    const send = (body: string, contentType?: string) =>
      POST(
        new Request('https://rebroid.test/api/public/v1/runs/run-1/cancel', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + credential, ...(contentType && { 'content-type': contentType }) },
          body: new ReadableStream({
            start(controller) {
              if (body) controller.enqueue(new TextEncoder().encode(body))
              controller.close()
            }
          }),
          duplex: 'half'
        } as RequestInit),
        { params: Promise.resolve({ segments: ['runs', 'run-1', 'cancel'] }) }
      )
    expect((await send('')).status).toBe(404)
    expect(paths.some(path => path.includes('run-1/cancel'))).toBe(true)
    expect((await send('{"x":1}')).status).toBe(415)
    expect((await send('{', 'application/json')).status).toBe(400)
  })

  it('publishes the reachable business operations and the separate capability endpoint', () => {
    const doc = publicApiDocument()
    const delivery = doc.paths['/hooks/{capability}']
    expect(Object.keys(delivery).sort()).toEqual(['delete', 'get', 'patch', 'post', 'put'])
    expect(delivery.get).not.toHaveProperty('requestBody')
    for (const operation of Object.values(delivery)) {
      expect(operation).toMatchObject({ security: [], responses: { '405': { headers: { Allow: {} } } } })
    }
    for (const op of publicOperations)
      expect(doc.paths['/api/public/v1' + op.path][op.method.toLowerCase()]).toMatchObject({
        'x-required-scope': op.scope,
        security: [{ personalToken: [] }]
      })
    expect(Object.keys(doc.paths)).not.toContain('/api/internal/automations/authorize')
    expect(doc.paths['/api/public/v1/workflows/{id}/runs'].post).toMatchObject({ responses: { 202: {} } })
    expect(doc.paths['/api/public/v1/workflows'].post).toMatchObject({
      requestBody: {
        content: { 'application/json': { schema: { properties: { secretChanges: { writeOnly: true } } } } }
      }
    })
  })
})

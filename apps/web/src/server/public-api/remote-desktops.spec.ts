import { beforeEach, describe, expect, it, vi } from 'vitest'
import { previewFeature } from '@/shared/testing/preview-features'
import { features, usePublicMachineApi } from '@/test/public-machine-api'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const id = '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e01'
const signInId = '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e02'
const lab = '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e03'
const options = { command: 'top', viewOnly: false, exclusive: false, keyboardLayout: null, effects: 'standard' }
const desktop = {
  id,
  name: 'Build server',
  protocol: 'ssh',
  host: '192.168.1.20',
  port: 22,
  connectsFrom: { hostId: 'local', name: 'rebroid', state: 'ready' },
  ownerUserId: 'admin',
  username: 'build',
  options,
  signInId,
  identity: { pinned: null, offered: null },
  lastOpenedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
}

describe('remote desktops through the public API', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api
  const reader = () => tokenFor(['remote-desktops:read'])
  const writer = () => tokenFor(['remote-desktops:read', 'remote-desktops:write'])
  const path = `/remote-desktops/${id}`

  beforeEach(() => {
    api.answers['GET /features'] = {
      ...features,
      features: [...features.features, previewFeature('feature.remote-desktops', 'automations')]
    }
    api.answers['GET /remote-desktops'] = { remoteDesktops: [desktop], available: true }
    api.answers[`GET ${path}`] = desktop
    api.answers[`PUT ${path}`] = desktop
    api.answers['POST /remote-desktops'] = desktop
  })

  it('lists and reads them without naming the saved sign-in', async () => {
    expect(await send(reader(), 'GET', '/remote-desktops')).toMatchObject({
      status: 200,
      body: { items: [{ id, host: '192.168.1.20' }], total: 1, available: true }
    })
    const { body } = await send(reader(), 'GET', path)
    expect(body).toMatchObject({ id, options, usesSavedSignIn: true })
    expect(JSON.stringify(body)).not.toContain(signInId)
  })

  it('lists where they can connect from', async () => {
    const hosts = [{ id: lab, name: 'Lab', state: 'away' }]
    api.answers['GET /remote-desktops/hosts'] = { hosts }
    expect(await send(writer(), 'GET', '/remote-desktops/hosts')).toMatchObject({ status: 200, body: hosts })
  })

  it('takes no changes with the scope to read, and no saved sign-in at all', async () => {
    expect((await send(reader(), 'PATCH', path, { name: 'Other' })).status).toBe(403)
    expect((await send(writer(), 'PATCH', path, { signInId })).status).toBe(400)
    expect(api.changes).toEqual([])
  })

  it('saves a new one with the usual port and without a sign-in', async () => {
    const body = { name: 'Office PC', protocol: 'rdp', host: 'office.example.com', options: { effects: 'full' } }
    expect((await send(writer(), 'POST', '/remote-desktops', body)).status).toBe(201)
    expect(api.changes).toEqual([
      {
        path: 'POST /remote-desktops',
        body: {
          ...body,
          port: 3389,
          username: '',
          options: { ...options, command: '', effects: 'full' },
          signInId: null
        }
      }
    ])
  })

  it.each<[string, { options?: { command: string } } & Record<string, unknown>, string | null]>([
    ['name', { name: 'Other' }, signInId],
    ['host', { host: 'elsewhere.example.com' }, null],
    ['port', { port: 2222 }, null],
    ['agent', { agentId: lab }, null],
    ['command', { options: { command: 'sh' } }, null]
  ])('changes the %s alone, and keeps the saved sign-in only where it was chosen for', async (_, changes, kept) => {
    expect((await send(writer(), 'PATCH', path, changes)).status).toBe(200)
    const { name, protocol, host, port, username } = desktop
    const { agentId = 'local', ...others } = changes
    expect(api.changes[0].body).toEqual({
      name,
      protocol,
      host,
      port,
      username,
      hostId: agentId,
      ...others,
      options: { ...options, ...changes.options },
      signInId: kept
    })
  })
})

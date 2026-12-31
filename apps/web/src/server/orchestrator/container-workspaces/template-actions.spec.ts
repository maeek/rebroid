import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { requireFeature } from '../features'
import {
  deleteWorkspaceTemplateAction,
  deleteWorkspaceTemplatesAction,
  offerWorkspaceTemplateAction,
  offerWorkspaceTemplatesAction,
  saveWorkspaceTemplateAction
} from './template-actions'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { SaveWorkspaceTemplateInput, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: { listGroups: vi.fn() } }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))

const id = '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d01'
const input: SaveWorkspaceTemplateInput = {
  name: 'Kiosk',
  description: '',
  enabled: true,
  image: { source: 'own', reference: 'ghcr.io/example/kiosk:1.0' },
  home: 'temporary',
  containersPerUser: 1,
  audience: 'groups',
  groupIds: ['readers'],
  settings: {
    memoryMb: 2048,
    cpus: 2,
    idleMinutes: null,
    clipboard: false,
    uploads: false,
    downloads: false,
    network: { internet: true, localNetworks: [], allLocalNetworks: false, egressGatewayId: null },
    appArguments: '',
    environment: [{ name: 'API_TOKEN', value: 'value-nobody-else-sees' }],
    command: ['/kiosk', '--key=argument-nobody-else-sees']
  }
}
const { image: _image, audience, groupIds, settings, ...shared } = input
const template: WorkspaceTemplate = {
  ...shared,
  id,
  image: { id: null, name: 'ghcr.io/example/kiosk:1.0', category: null, downloadMb: null },
  idleMinutes: 60,
  needsFirewall: false,
  management: { audience, groupIds, settings, imageReference: 'ghcr.io/example/kiosk:1.0', containers: 0 },
  createdAt: '2026-12-24T10:00:00.000Z',
  updatedAt: '2026-12-24T10:00:00.000Z'
}
const fetchMock = vi.fn()
const root = '/api/v1/container-workspaces/templates'
const calls = () =>
  (fetchMock.mock.calls as [string, RequestInit][]).map(
    ([url, init]) => `${init.method ?? 'GET'} ${new URL(url).pathname}`
  )

const signIn = (isPlatformAdmin: boolean) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'admin-1',
    name: 'Alex',
    username: 'alex',
    isPlatformAdmin,
    groupIds: [],
    effectivePermissions: Object.fromEntries(
      ['view', 'create', 'operate', 'open', 'control'].map(name => [`container-workspaces:${name}`, true])
    )
  } as unknown as PublicUser)

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(async (_url: string, init: RequestInit) =>
    init.method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json(template)
  )
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(userService.listGroups).mockResolvedValue([{ id: 'readers' }] as never)
  signIn(true)
})
afterEach(() => vi.unstubAllGlobals())

describe('workspace template actions', () => {
  it.each([
    ['create', () => saveWorkspaceTemplateAction({ id: null, ...input })],
    ['update', () => saveWorkspaceTemplateAction({ id, ...input })],
    ['offer', () => offerWorkspaceTemplateAction({ id, enabled: false })],
    ['delete', () => deleteWorkspaceTemplateAction(id)]
  ])('%s is for administrators only, whatever else an account may do', async (_name, run) => {
    signIn(false)
    expect(await run()).toMatchObject({ ok: false, error: { status: 403 } })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('creates and replaces a template', async () => {
    expect(await saveWorkspaceTemplateAction({ id: null, ...input })).toMatchObject({ ok: true, data: { id } })
    expect(await saveWorkspaceTemplateAction({ id, ...input })).toMatchObject({ ok: true, data: { id } })
    expect(calls()).toEqual([`POST ${root}`, `PUT ${root}/${id}`])
    expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event.action)).toEqual([
      'container_workspace_template.create',
      'container_workspace_template.update'
    ])
  })

  it('records what is offered to whom, and never a variable, an argument or a command', async () => {
    await saveWorkspaceTemplateAction({ id: null, ...input })
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        actorUserId: 'admin-1',
        resourceType: 'container_workspace_template',
        resourceId: id,
        resourceLabel: 'Kiosk',
        details: { enabled: true, audience: 'groups', image: 'ghcr.io/example/kiosk:1.0' }
      })
    )
    expect(JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)).not.toMatch(/API_TOKEN|nobody-else-sees/)
  })

  it('refuses a group that does not exist, and asks about none while everyone may use it', async () => {
    expect(await saveWorkspaceTemplateAction({ id: null, ...input, groupIds: ['readers', 'gone'] })).toMatchObject({
      ok: false,
      error: { code: 'validation', messageKey: 'errors.containerWorkspaces.groupMissing' }
    })
    expect(fetchMock).not.toHaveBeenCalled()
    vi.mocked(userService.listGroups).mockClear()
    expect(await saveWorkspaceTemplateAction({ id: null, ...input, audience: 'everyone', groupIds: [] })).toMatchObject(
      {
        ok: true
      }
    )
    expect(userService.listGroups).not.toHaveBeenCalled()
  })

  it('names the fields the orchestrator refused, and records nothing', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json(
        { code: 'validation', message: 'More memory than an account may use.', fields: ['settings.memoryMb'] },
        { status: 400 }
      )
    )
    expect(await saveWorkspaceTemplateAction({ id, ...input })).toMatchObject({
      ok: false,
      error: { fieldErrors: { 'settings.memoryMb': ['More memory than an account may use.'] } }
    })
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('says that variables cannot be stored without the keyring', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({ code: 'workspace_key_unavailable', message: 'No keyring.' }, { status: 503 })
    )
    expect(await saveWorkspaceTemplateAction({ id: null, ...input })).toMatchObject({
      ok: false,
      error: { messageKey: 'errors.orchestrator.workspace_key_unavailable' }
    })
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it.each([
    ['an id that is not a UUID', () => saveWorkspaceTemplateAction({ id: '../platform', ...input })],
    [
      'a variable that belongs to Rebroid',
      () =>
        saveWorkspaceTemplateAction({
          id: null,
          ...input,
          settings: { ...input.settings, environment: [{ name: 'PASSWORD', value: 'x' }] }
        })
    ]
  ])('refuses %s before it calls the orchestrator', async (_name, run) => {
    expect(await run()).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('offers a template as it is stored, without the groups that are gone', async () => {
    const management = { ...template.management!, groupIds: ['readers', 'gone'] }
    fetchMock.mockImplementation(async () => Response.json({ ...template, enabled: false, management }))
    expect(await offerWorkspaceTemplateAction({ id, enabled: true })).toMatchObject({ ok: true })
    expect(calls()).toEqual([`GET ${root}/${id}`, `PUT ${root}/${id}`])
    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toEqual(input)
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ action: 'container_workspace_template.update' })
    )
  })

  it('does not replace settings that this release cannot read', async () => {
    const management = { ...template.management!, settings: null }
    fetchMock.mockImplementation(async () => Response.json({ ...template, management }))
    expect(await offerWorkspaceTemplateAction({ id, enabled: true })).toMatchObject({
      ok: false,
      error: { messageKey: 'errors.containerWorkspaces.settingsUnreadable' }
    })
    expect(calls()).toEqual([`GET ${root}/${id}`])
  })

  it('answers for each template of a selection, and checks each one for itself', async () => {
    expect(await offerWorkspaceTemplatesAction([id, '../platform'], true)).toMatchObject({
      ok: true,
      data: [
        { ok: true, data: { id } },
        { ok: false, error: { code: 'validation' } }
      ]
    })
    expect(await deleteWorkspaceTemplatesAction([id])).toMatchObject({ ok: true, data: [{ ok: true }] })
    expect(calls()).toEqual([`GET ${root}/${id}`, `PUT ${root}/${id}`, `GET ${root}/${id}`, `DELETE ${root}/${id}`])
    signIn(false)
    fetchMock.mockClear()
    const refused = { ok: true, data: [{ ok: false, error: { status: 403 } }] }
    expect(await offerWorkspaceTemplatesAction([id], false)).toMatchObject(refused)
    expect(await deleteWorkspaceTemplatesAction([id])).toMatchObject(refused)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('deletes a template and records its name', async () => {
    expect(await deleteWorkspaceTemplateAction(id)).toMatchObject({ ok: true })
    expect(calls()).toEqual([`GET ${root}/${id}`, `DELETE ${root}/${id}`])
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ action: 'container_workspace_template.delete', resourceLabel: 'Kiosk' })
    )
  })
})

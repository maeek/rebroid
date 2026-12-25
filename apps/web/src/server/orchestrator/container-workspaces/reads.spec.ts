import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readWhileOn, requireFeature } from '../features'
import { containerWorkspacesClient as client } from './client'
import {
  readContainerWorkspace,
  readContainerWorkspaceCatalog,
  readContainerWorkspaces,
  readWorkspaceTemplate,
  readWorkspaceTemplates
} from './reads'
import type { PublicUser } from '@/shared/contracts/auth-user'

vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('../features', () => ({ readWhileOn: vi.fn(), requireFeature: vi.fn() }))
vi.mock('./client', () => ({
  containerWorkspacesClient: {
    list: vi.fn(),
    get: vi.fn(),
    getCatalog: vi.fn(),
    listTemplates: vi.fn(),
    getTemplate: vi.fn()
  }
}))

const id = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
const caller = { userId: 'user-1', scope: 'owner', groupIds: ['readers'] }

const signIn = (view: boolean, isPlatformAdmin = false) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'user-1',
    isPlatformAdmin,
    groupIds: ['readers'],
    effectivePermissions: { 'container-workspaces:view': view }
  } as unknown as PublicUser)

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(readWhileOn).mockImplementation((_key, read) => read())
  vi.mocked(client.list).mockResolvedValue({ workspaces: [], unavailable: undefined })
  signIn(true)
})

describe('container workspace reads', () => {
  it('ask for what the account may see', async () => {
    await readContainerWorkspaces()
    expect(readWhileOn).toHaveBeenCalledWith('feature.container-workspaces', expect.any(Function), { workspaces: [] })
    expect(client.list).toHaveBeenCalledWith(caller)
    await readContainerWorkspace(id)
    expect(client.get).toHaveBeenCalledWith(caller, id)
    await readContainerWorkspaceCatalog()
    expect(client.getCatalog).toHaveBeenCalledWith(caller)
    await readWorkspaceTemplates()
    expect(client.listTemplates).toHaveBeenCalledWith(caller)
  })

  it('need the permission to view', async () => {
    signIn(false)
    for (const read of [
      readContainerWorkspaces,
      readContainerWorkspaceCatalog,
      readWorkspaceTemplates,
      () => readContainerWorkspace(id)
    ])
      await expect(read()).rejects.toMatchObject({ code: 'forbidden', status: 403 })
  })

  it('list nothing while the feature is off, and refuse the other reads', async () => {
    vi.mocked(readWhileOn).mockImplementation(async (_key, _read, off) => off)
    vi.mocked(requireFeature).mockRejectedValue(
      new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    )
    expect(await readContainerWorkspaces()).toEqual({ workspaces: [] })
    await expect(readContainerWorkspace(id)).rejects.toMatchObject({ status: 404 })
    await expect(readContainerWorkspaceCatalog()).rejects.toMatchObject({ status: 404 })
    await expect(readWorkspaceTemplates()).rejects.toMatchObject({ status: 404 })
    expect(client.list).not.toHaveBeenCalled()
    expect(client.get).not.toHaveBeenCalled()
  })

  it('give one template with its settings to administrators only', async () => {
    await expect(readWorkspaceTemplate(id)).rejects.toMatchObject({ status: 403 })
    expect(client.getTemplate).not.toHaveBeenCalled()
    signIn(true, true)
    await readWorkspaceTemplate(id)
    expect(client.getTemplate).toHaveBeenCalledWith({ ...caller, scope: 'all' }, id)
  })

  it('refuse an id that is not a UUID', async () => {
    await expect(readContainerWorkspace('../platform')).rejects.toMatchObject({ status: 400 })
    expect(client.get).not.toHaveBeenCalled()
  })
})

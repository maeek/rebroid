import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fullPermissions } from '@/shared/permissions/permissions'
import { assertCanManageApplicationFiles, assertCanTransferApplicationFiles } from './runtime-file-access'

const mocks = vi.hoisted(() => ({ actor: vi.fn(), app: vi.fn() }))
vi.mock('../current-user', () => ({ getCurrentUserContext: mocks.actor }))
vi.mock('./catalog-client', () => ({ orchestratorAppCatalogClient: { getApplication: mocks.app } }))

const context = (permissions: Record<string, boolean>) => ({ ownerUserId: 'user-1', permissions })

describe('runtime file access', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.app.mockResolvedValue({ id: 'app-1', ownerUserId: 'user-1' })
  })

  it('requires transfer permission for listing, preview, upload, and download access', async () => {
    mocks.actor.mockResolvedValue(context({}))

    await expect(assertCanTransferApplicationFiles('app-1')).rejects.toMatchObject({
      code: 'forbidden',
      status: 403
    })

    expect(mocks.actor).toHaveBeenCalledWith('api')
    expect(mocks.app).not.toHaveBeenCalled()

    mocks.actor.mockResolvedValue(context({ 'applications:transfer-files': true }))
    await expect(assertCanTransferApplicationFiles('app-1')).resolves.toMatchObject({ app: { id: 'app-1' } })
  })

  it('requires the explicitly granted manage-files permission for mutations', async () => {
    mocks.actor.mockResolvedValue(context({ 'applications:transfer-files': true }))

    await expect(assertCanManageApplicationFiles('app-1')).rejects.toMatchObject({
      code: 'forbidden',
      status: 403
    })

    mocks.actor.mockResolvedValue(context({ 'applications:transfer-files': true, 'applications:manage-files': true }))
    await expect(assertCanManageApplicationFiles('app-1')).resolves.toMatchObject({ app: { id: 'app-1' } })
  })

  it('denies mutations when the owner has manage-files without file workspace access', async () => {
    mocks.actor.mockResolvedValue(context({ 'applications:manage-files': true }))

    await expect(assertCanManageApplicationFiles('app-1')).rejects.toMatchObject({ code: 'forbidden', status: 403 })
  })

  it('accepts both file permissions from the administrator group after ownership checking', async () => {
    mocks.actor.mockResolvedValue(context(fullPermissions))

    await expect(assertCanTransferApplicationFiles('app-1')).resolves.toBeDefined()
    await expect(assertCanManageApplicationFiles('app-1')).resolves.toBeDefined()
    expect(mocks.app).toHaveBeenCalledTimes(2)
  })
})

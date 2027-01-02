import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

const mocks = vi.hoisted(() => ({
  hasInternalSecret: vi.fn(),
  getCurrentUser: vi.fn(),
  getCurrentSessionIdentity: vi.fn(),
  getAuthenticatedUser: vi.fn(),
  readUsersFile: vi.fn(),
  recordAuditEvent: vi.fn()
}))

vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: mocks.hasInternalSecret }))
vi.mock('@/server/auth/authorization', () => ({
  getCurrentUser: mocks.getCurrentUser,
  getCurrentSessionIdentity: mocks.getCurrentSessionIdentity,
  getAuthenticatedUser: mocks.getAuthenticatedUser
}))
vi.mock('@/server/auth/user-store', () => ({ readUsersFile: mocks.readUsersFile }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: mocks.recordAuditEvent }))

const admin = { id: 'admin', name: 'Admin', username: 'admin', isPlatformAdmin: true }
const operator = { id: 'operator', name: 'Operator', username: 'operator', isPlatformAdmin: false }
const fileName = 'rebroid-backup-20261213T100000Z.zip'

const authorize = (query: string) => GET(new Request(`http://127.0.0.1:3101/api/internal/backups/authorize?${query}`))

beforeEach(() => {
  vi.resetAllMocks()
  mocks.hasInternalSecret.mockReturnValue(true)
  mocks.getCurrentUser.mockResolvedValue(admin)
  mocks.getCurrentSessionIdentity.mockResolvedValue({ sessionId: 'session' })
  mocks.getAuthenticatedUser.mockResolvedValue(admin)
  mocks.readUsersFile.mockResolvedValue({ users: [admin], groups: [] })
})

describe('backup transfer authorization', () => {
  it('rejects callers without the internal secret', async () => {
    mocks.hasInternalSecret.mockReturnValue(false)
    const response = await authorize(`operation=download&file=${fileName}`)
    expect(response.status).toBe(401)
    expect(mocks.getCurrentUser).not.toHaveBeenCalled()
  })

  it('lets a platform administrator download a backup and audits the download', async () => {
    const response = await authorize(`operation=download&file=${fileName}&first=1`)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    await expect(response.json()).resolves.toEqual({ userId: 'admin', label: 'Admin' })
    expect(mocks.getCurrentUser).toHaveBeenCalledWith('api')
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'admin',
        category: 'backup',
        action: 'backup.downloaded',
        resourceType: 'backup_file',
        resourceId: fileName
      })
    )
  })

  it('authorizes every request of a download but audits it once', async () => {
    const resumed = 'rebroid-backup-20261214T100000Z.zip'
    await authorize(`operation=download&file=${resumed}&first=1`)
    expect((await authorize(`operation=download&file=${resumed}&first=0`)).status).toBe(200)
    expect(mocks.recordAuditEvent).toHaveBeenCalledOnce()
    expect((await authorize(`operation=download&file=${resumed}&first=maybe`)).status).toBe(400)
  })

  it('audits a download that leaves out the first byte, also of a file that another sign-in downloaded', async () => {
    const partial = `operation=download&file=rebroid-backup-20261215T100000Z.zip&first=0`
    await authorize(partial)
    await authorize(partial)
    expect(mocks.recordAuditEvent).toHaveBeenCalledOnce()
    mocks.getCurrentSessionIdentity.mockResolvedValue({ sessionId: 'another' })
    await authorize(partial)
    expect(mocks.recordAuditEvent).toHaveBeenCalledTimes(2)
  })

  it('refuses users who are not platform administrators or not signed in', async () => {
    mocks.getCurrentUser.mockResolvedValueOnce(operator)
    expect((await authorize(`operation=download&file=${fileName}`)).status).toBe(403)
    mocks.getCurrentUser.mockRejectedValueOnce(new Error('Sign in to continue.'))
    expect((await authorize('operation=upload')).status).toBe(403)
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses unknown operations and download names that are not backups', async () => {
    expect((await authorize('operation=delete')).status).toBe(400)
    expect((await authorize('operation=download')).status).toBe(400)
    expect((await authorize('operation=download&file=../web.sqlite')).status).toBe(400)
    expect(mocks.getCurrentUser).not.toHaveBeenCalled()
  })

  it('lets the initial administrator upload during setup while web holds only that account', async () => {
    const response = await authorize('operation=setup-upload')
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ userId: 'admin', label: 'Admin' })
    expect(mocks.getAuthenticatedUser).toHaveBeenCalled()
    expect(mocks.getCurrentUser).not.toHaveBeenCalled()
  })

  it('refuses a setup upload once web holds other accounts, or from a non-administrator', async () => {
    mocks.readUsersFile.mockResolvedValueOnce({ users: [admin, operator], groups: [] })
    expect((await authorize('operation=setup-upload')).status).toBe(403)
    mocks.getAuthenticatedUser.mockResolvedValueOnce(operator)
    mocks.readUsersFile.mockResolvedValueOnce({ users: [operator], groups: [] })
    expect((await authorize('operation=setup-upload')).status).toBe(403)
    mocks.getAuthenticatedUser.mockRejectedValueOnce(new Error('NEXT_REDIRECT'))
    expect((await authorize('operation=setup-upload')).status).toBe(403)
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled()
  })
})

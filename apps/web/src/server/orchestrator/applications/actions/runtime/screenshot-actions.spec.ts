import { beforeEach, expect, it, vi } from 'vitest'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorAppRuntimeClient } from '../../runtime-client'
import { assertCanUseOwnedApplicationRuntime } from '../common/action-helpers'
import { captureApplicationScreenshotAction } from './screenshot-actions'

vi.mock('@/server/audit/application-event', () => ({ recordApplicationAudit: vi.fn() }))
vi.mock('../../runtime-client', () => ({ orchestratorAppRuntimeClient: { captureScreenshot: vi.fn() } }))
vi.mock('../common/action-helpers', () => ({
  assertCanUseOwnedApplicationRuntime: vi.fn(),
  ownedRuntimeMessage: 'Own devices only.',
  requireApplicationPermissions: vi.fn()
}))

const id = 'device-1'
const screenshot = { capturedAt: '2026-12-21T10:00:00.000Z', dataUrl: 'data:image/png;base64,' }

beforeEach(() => vi.resetAllMocks())

it('returns the screenshot and records the capture', async () => {
  vi.mocked(assertCanUseOwnedApplicationRuntime).mockResolvedValue({
    app: { name: 'Pixel' },
    user: { ownerUserId: 'owner' }
  } as never)
  vi.mocked(orchestratorAppRuntimeClient.captureScreenshot).mockResolvedValue(screenshot as never)
  expect(await captureApplicationScreenshotAction(id)).toMatchObject({ ok: true, data: screenshot })
  expect(recordApplicationAudit).toHaveBeenCalledWith('owner', 'application.screenshot.capture', { id, name: 'Pixel' })
})

it('returns the refusal as a result, so its message survives a production build', async () => {
  vi.mocked(assertCanUseOwnedApplicationRuntime).mockRejectedValue(
    new PublicActionError('You do not have permission to capture screenshots.', { code: 'forbidden', status: 403 })
  )
  expect(await captureApplicationScreenshotAction(id)).toMatchObject({
    ok: false,
    error: { message: 'You do not have permission to capture screenshots.', status: 403 }
  })
  expect(orchestratorAppRuntimeClient.captureScreenshot).not.toHaveBeenCalled()
  expect(recordApplicationAudit).not.toHaveBeenCalled()
})

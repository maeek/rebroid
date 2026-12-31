import { expect, it, vi } from 'vitest'
import { createViewerTranslator } from '@/features/applications/viewer/viewer-translator.testing'
import { PublicActionError } from '@/server/errors/public-action-error'
import { loadViewerPageApplication } from '@/server/orchestrator/applications/viewer-grant-access'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { resolveDisplayViewerPageState } from './display-viewer-page-state'
import type { AndroidApplication } from '@/shared/contracts/application'

vi.mock('@/server/orchestrator/applications/viewer-grant-access', () => ({
  loadViewerPageApplication: vi.fn()
}))

const id = 'app'
const t = createViewerTranslator('viewer.page')

const mockSessionError = (error: Error, startedAt: number, completedAt: number) => {
  const app = {
    id,
    status: {
      currentStatus: 'running',
      lifecycleStage: 'ready',
      lastStartedAt: new Date(startedAt).toISOString(),
      provisioningCompletedAt: new Date(completedAt).toISOString()
    },
    runtime: { image: 'redroid/redroid:14.0.0-latest' }
  } as AndroidApplication
  vi.mocked(loadViewerPageApplication).mockResolvedValue({
    app,
    isForeignOwnedApp: false,
    openSession: vi.fn().mockRejectedValue(error)
  })
}

it('offers a safe route back when app lookup cannot disclose the resource', async () => {
  vi.mocked(loadViewerPageApplication).mockRejectedValueOnce(
    new PublicActionError('Private app', { code: 'not_found', status: 404 })
  )

  await expect(resolveDisplayViewerPageState({ t, id })).resolves.toMatchObject({
    kind: 'splash',
    title: 'App unavailable'
  })
})

it('links to the accessible app without requesting a grant when it is stopped', async () => {
  const openSession = vi.fn()
  vi.mocked(loadViewerPageApplication).mockResolvedValueOnce({
    app: { id, status: { currentStatus: 'stopped' } } as AndroidApplication,
    isForeignOwnedApp: false,
    openSession
  })

  await expect(resolveDisplayViewerPageState({ t, id })).resolves.toMatchObject({
    kind: 'splash',
    title: 'App is stopped',
    appHref: '/machines/android/app'
  })
  expect(openSession).not.toHaveBeenCalled()
})

it('does not retry past the current runtime’s startup window', async () => {
  const now = Date.now()
  mockSessionError(new OrchestratorRequestError('Sidecar unavailable', 503), now - 180_000, now - 60_000)

  await expect(resolveDisplayViewerPageState({ t, id })).resolves.toMatchObject({ kind: 'splash', retry: true })
})

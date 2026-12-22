import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { requestApplicationStartAction } from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { actionOk } from '@/shared/actions/action-result'
import { ApplicationFailureNotice } from './app-failure-notice'
import { previewApp } from './app-resource-preview-data'
import { useApplicationViewerApp } from './application-viewer-context'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('./application-viewer-context', () => ({ useApplicationViewerApp: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  requestApplicationStartAction: vi.fn()
}))

const failedApp = { ...previewApp, status: 'error' as const }

it.each([
  [false, true],
  [true, false]
])('starts the failed app again unless starting is blocked (blocked: %s)', (startBlocked, enabled) => {
  vi.mocked(useApplicationViewerApp).mockReturnValue({
    canStartCurrentApp: true,
    setApp: vi.fn()
  } as unknown as ReturnType<typeof useApplicationViewerApp>)
  render(
    <ApplicationFailureNotice
      app={failedApp}
      canDiagnose={false}
      startBlocked={startBlocked}
    />
  )
  const start = screen.getByRole('button', { name: 'Start app' })
  if (enabled) expect(start).toBeEnabled()
  else expect(start).toBeDisabled()
})

it('does not put an accepted start over what the device did since', async () => {
  const setApp = vi.fn()
  vi.mocked(requestApplicationStartAction).mockResolvedValue(
    actionOk({ status: 'provisioning' as const, lifecycleStage: 'queued' as const, message: null })
  )
  vi.mocked(useApplicationViewerApp).mockReturnValue({
    canStartCurrentApp: true,
    setApp
  } as unknown as ReturnType<typeof useApplicationViewerApp>)
  render(
    <ApplicationFailureNotice
      app={failedApp}
      canDiagnose={false}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Start app' }))
  await waitFor(() => expect(setApp).toHaveBeenCalledOnce())
  const [update] = setApp.mock.calls[0]
  const failedAgain = { ...failedApp, updatedAt: new Date(failedApp.updatedAt.getTime() + 1) }
  expect(update(failedApp)).toMatchObject({ status: 'provisioning' })
  expect(update(failedAgain)).toBe(failedAgain)
})

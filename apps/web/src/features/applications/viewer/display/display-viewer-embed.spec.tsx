import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { defaultViewerSettings } from '@/features/applications/viewer/settings/viewer-settings'
import { getScrcpySessionAction } from '@/server/orchestrator/applications/actions/runtime/viewer-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { DisplayViewerEmbed } from './display-viewer-embed'
import type { ScrcpySession } from '@/shared/contracts/application'

vi.mock('@/server/orchestrator/applications/actions/runtime/viewer-actions', () => ({
  getScrcpySessionAction: vi.fn()
}))
vi.mock('./display-viewer-shell/display-viewer-shell', () => ({ DisplayViewerShell: () => null }))
vi.mock('@/features/applications/viewer/mini-player/pinned-viewer-context', () => ({
  usePinnedViewer: vi.fn(() => null)
}))

const sessionWithoutDisplay: ScrcpySession = {
  applicationId: previewApp.id,
  player: 'webcodecs',
  viewerServiceConfigured: true,
  viewerTargetConnected: true,
  viewerMessage: null,
  viewerError: null,
  displaySession: null
}

const unavailable = actionError({ code: 'upstream_unavailable', message: 'Sidecar unreachable' })

it('allows a retry when the managed display sidecar cannot execute ADB', async () => {
  const openSession = vi.mocked(getScrcpySessionAction)
  openSession
    .mockResolvedValueOnce(
      actionOk({
        ...sessionWithoutDisplay,
        viewerTargetConnected: false,
        viewerError: {
          code: 'adb_missing',
          retryable: false,
          message: 'ADB missing',
          exitCode: 127,
          command: null,
          stdout: null,
          stderr: null
        }
      })
    )
    .mockResolvedValueOnce(unavailable)
  render(
    <DisplayViewerEmbed
      app={{ ...previewApp, status: 'running' }}
      viewerSettings={defaultViewerSettings}
      canControlViewer
      canCaptureScreenshot
    />,
    { wrapper: QueryClientWrapper }
  )
  const alert = within(await screen.findByRole('alert'))
  expect(alert.getByText('ADB is unavailable in the managed display service.')).toBeVisible()
  fireEvent.click(alert.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Rebroid could not start a display session.')).toBeVisible()
})

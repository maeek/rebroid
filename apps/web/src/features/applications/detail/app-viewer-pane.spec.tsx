import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { AppViewerPowerProvider } from '@/features/applications/viewer/actions/app-viewer-power-action/app-viewer-power-action'
import { RuntimePowerButton } from '@/features/applications/viewer/actions/app-viewer-power-action/controls/runtime-power-button'
import { viewerSettingsFromDefaults } from '@/features/applications/viewer/settings/viewer-settings'
import { requestApplicationStartAction } from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { actionOk } from '@/shared/actions/action-result'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { previewApp } from './app-resource-preview-data'
import { AppViewerPane } from './app-viewer-pane'
import { ApplicationViewerContext } from './application-viewer-context'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/shared/model/recent-apps/recent-apps', async importOriginal => ({
  ...(await importOriginal<typeof import('@/shared/model/recent-apps/recent-apps')>()),
  rememberRecentApp: vi.fn()
}))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  requestApplicationStartAction: vi.fn()
}))
vi.mock('./app-viewer-streaming-settings', () => ({ AppViewerStreamingSettings: () => null }))
vi.mock('@/features/applications/viewer/display/display-viewer-embed', () => ({ DisplayViewerEmbed: () => null }))

const startButtons = ['Start', 'Start Inventory worker']

const renderStopped = ({ switchProfile = true, canAttach = true, canStart = true } = {}) => {
  const setApp = vi.fn()
  render(
    <ApplicationViewerContext.Provider
      value={{
        app: { ...previewApp, status: 'stopped', lifecycleStage: 'stopped' },
        setApp,
        canAttach,
        canStartCurrentApp: canAttach && canStart,
        isForeignOwnedApp: !canAttach,
        canCaptureScreenshot: false,
        canControlViewer: false,
        canViewInfrastructure: false,
        canViewAuditActivity: false,
        permissions: { 'applications:start': canStart, 'applications:switch-profile': switchProfile },
        initialSettings: defaultOrchestratorUiSettings,
        viewerSettings: viewerSettingsFromDefaults(defaultOrchestratorUiSettings),
        setViewerSettings: vi.fn()
      }}
    >
      <AppViewerPowerProvider>
        <RuntimePowerButton />
        <AppViewerPane />
      </AppViewerPowerProvider>
    </ApplicationViewerContext.Provider>
  )
  return { setApp }
}

beforeEach(() => {
  vi.mocked(requestApplicationStartAction)
    .mockReset()
    .mockResolvedValue(actionOk({ status: 'provisioning', lifecycleStage: 'queued', message: null }))
})

it.each(startButtons)('opens the profile choice from "%s" before sending the start request', async name => {
  const { setApp } = renderStopped()
  fireEvent.click(screen.getByRole('button', { name }))
  const dialog = screen.getByRole('dialog', { name: 'Start app' })
  expect(requestApplicationStartAction).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Start app' }))
  await waitFor(() => expect(setApp).toHaveBeenCalledTimes(1))
  expect(requestApplicationStartAction).toHaveBeenCalledExactlyOnceWith(previewApp.id, {
    profileMode: 'persistent',
    profileName: 'default'
  })
})

it.each(startButtons)('starts with the current profile from "%s" when the user cannot switch profiles', async name => {
  const { setApp } = renderStopped({ switchProfile: false })
  fireEvent.click(screen.getByRole('button', { name }))
  await waitFor(() => expect(setApp).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(requestApplicationStartAction).toHaveBeenCalledExactlyOnceWith(previewApp.id)
})

it.each([{ canStart: false }, { canAttach: false }])('withholds viewer Start when access is missing (%o)', access => {
  renderStopped(access)
  expect(screen.queryByRole('button', { name: 'Start Inventory worker' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled()
})

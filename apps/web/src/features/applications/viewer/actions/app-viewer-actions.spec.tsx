import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { ApplicationViewerContext } from '@/features/applications/detail/application-viewer-context'
import { viewerSettingsFromDefaults } from '@/features/applications/viewer/settings/viewer-settings'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { AppViewerActions } from './app-viewer-actions'
import { AppViewerPowerProvider } from './app-viewer-power-action/app-viewer-power-action'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  requestApplicationDeletionAction: vi.fn(),
  requestApplicationStartAction: vi.fn()
}))

const renderActions = ({
  permissions = {
    'applications:start': true,
    'applications:stop': true,
    'applications:switch-profile': true,
    'applications:delete': true
  },
  isForeignOwnedApp = false
}: { permissions?: PermissionMap; isForeignOwnedApp?: boolean } = {}) =>
  render(
    <ApplicationViewerContext.Provider
      value={{
        app: { ...previewApp, status: 'stopped', lifecycleStage: 'stopped', running: false },
        setApp: vi.fn(),
        canAttach: !isForeignOwnedApp,
        canStartCurrentApp: !isForeignOwnedApp,
        isForeignOwnedApp,
        canCaptureScreenshot: false,
        canControlViewer: false,
        canViewInfrastructure: false,
        canViewAuditActivity: false,
        permissions,
        initialSettings: defaultOrchestratorUiSettings,
        viewerSettings: viewerSettingsFromDefaults(defaultOrchestratorUiSettings),
        setViewerSettings: vi.fn()
      }}
    >
      <AppViewerPowerProvider>
        <AppViewerActions mode='resource' />
      </AppViewerPowerProvider>
    </ApplicationViewerContext.Provider>
  )

const menuItems = () => screen.getAllByRole('menuitem').map(item => item.textContent)

it('offers Start and every device action from one menu', async () => {
  renderActions()
  expect(screen.getByRole('button', { name: 'Start' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Device actions' }))
  await screen.findByRole('menuitem', { name: 'Delete app' })
  expect(menuItems()).toEqual([
    'Start with defaults',
    'Start with profile',
    'Stop',
    'Restart',
    'Recreate runtime…',
    'Profiles',
    'Export definition',
    'Delete app'
  ])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete app' }))
  expect(await screen.findByRole('dialog', { name: `Delete ${previewApp.name}?` })).toBeVisible()
})

it('keeps device actions for viewers who cannot control the runtime', async () => {
  renderActions({ permissions: {} })
  expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Device actions' }))
  await screen.findByRole('menuitem', { name: 'Export definition' })
  expect(menuItems()).toEqual(['Profiles', 'Export definition'])
})

it('leaves runtime actions out for an app another user owns', async () => {
  renderActions({ isForeignOwnedApp: true })
  expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Device actions' }))
  await screen.findByRole('menuitem', { name: 'Delete app' })
  expect(menuItems()).toEqual(['Profiles', 'Export definition', 'Delete app'])
})

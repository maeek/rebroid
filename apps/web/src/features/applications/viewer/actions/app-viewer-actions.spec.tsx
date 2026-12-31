import type { ReactElement } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { ApplicationViewerContext } from '@/features/applications/detail/application-viewer-context'
import { viewerSettingsFromDefaults } from '@/features/applications/viewer/settings/viewer-settings'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { WithQueries } from '@/test/with-queries'
import { AppViewerActions } from './app-viewer-actions'
import { AppViewerPowerProvider } from './app-viewer-power-action/app-viewer-power-action'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  requestApplicationDeletionAction: vi.fn(),
  requestApplicationStartAction: vi.fn()
}))

const viewerActions = ({
  permissions = {
    'applications:start': true,
    'applications:stop': true,
    'applications:switch-profile': true,
    'applications:delete': true
  },
  isForeignOwnedApp = false,
  app = {},
  actions = <AppViewerActions />
}: {
  permissions?: PermissionMap
  isForeignOwnedApp?: boolean
  app?: Partial<AppDefinition>
  actions?: ReactElement
} = {}) => (
  <ApplicationViewerContext.Provider
    value={{
      app: { ...previewApp, status: 'stopped', lifecycleStage: 'stopped', running: false, ...app },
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
    <AppViewerPowerProvider>{actions}</AppViewerPowerProvider>
  </ApplicationViewerContext.Provider>
)

const renderActions = (options?: Parameters<typeof viewerActions>[0]) =>
  render(viewerActions(options), { wrapper: WithQueries })

const menuItems = () => screen.getAllByRole('menuitem').map(item => item.textContent)

it('leaves runtime actions out for an app another user owns', async () => {
  renderActions({ isForeignOwnedApp: true })
  expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Device actions' }))
  await screen.findByRole('menuitem', { name: 'Delete app' })
  expect(menuItems()).toEqual(['Profiles', 'Export definition', 'Delete app'])
})

const disabledItems = () =>
  screen
    .getAllByRole('menuitem')
    .filter(item => item.hasAttribute('data-disabled'))
    .map(item => item.textContent)

it('blocks starting with a reason', async () => {
  const reason = 'Save or discard your changes before starting the device.'
  renderActions({ actions: <AppViewerActions startBlockedReason={reason} /> })
  const start = screen.getByRole('button', { name: 'Start' })
  expect(start).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(start)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Device actions' }))
  expect(await screen.findByText(reason)).toBeVisible()
  expect(disabledItems()).toEqual(['Start with defaults', 'Start with profile', 'Stop', 'Restart', 'Recreate runtime'])
})

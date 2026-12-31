import type { ReactNode } from 'react'
import { render as renderWithProviders, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { AppResourceHome, AppTechnicalDetails } from './app-resource-home'
import { appResourcePreviewFeatures, previewApp } from './app-resource-preview-data'
import { useApplicationViewerApp } from './application-viewer-context'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn() })
}))
vi.mock('./application-viewer-context', () => ({ useApplicationViewerApp: vi.fn() }))
vi.mock('@/features/applications/viewer/actions/app-viewer-actions', () => ({ AppViewerActions: () => null }))
vi.mock('@/features/applications/viewer/diagnostics/app-resource-usage', () => ({
  AppResourceUsage: () => <div>Resource usage</div>
}))
vi.mock('@/features/applications/viewer/diagnostics/app-startup-timings', () => ({
  AppStartupTimings: () => <div>Startup timings</div>
}))
vi.mock('@/features/applications/viewer/logs/app-logs-content', () => ({
  AppLogsContent: () => <div>Diagnostic log content</div>
}))
vi.mock('@/features/applications/manage/app-manage-technical-details', () => ({
  AppManageTechnicalDetails: () => <div>Backend details</div>
}))
const app = {
  ...previewApp,
  id: 'app-1',
  name: 'Example app',
  status: 'error',
  running: false,
  lifecycleStage: 'error',
  statusDetail: { code: 'error', tone: 'error', title: 'Startup failed', description: 'Android did not boot.' },
  failure: {
    code: 'unknown',
    operation: 'start',
    stage: 'android_booting',
    retryable: true,
    technical: 'Boot failed.',
    exitCode: null,
    occurredAt: '2026-11-07T10:05:00.000Z',
    cause: null
  },
  memoryLimitMb: null,
  cpuLimitCpus: null,
  profileMode: 'persistent',
  containerImage: 'redroid:test',
  recreateContainerOnNextStart: true
} satisfies AppDefinition

const setup = (permissions = {}, isForeignOwnedApp = false, application: AppDefinition = app) => {
  vi.mocked(useApplicationViewerApp).mockReturnValue({ app: application, permissions, isForeignOwnedApp } as ReturnType<
    typeof useApplicationViewerApp
  >)
}
const render = (node: ReactNode) =>
  renderWithProviders(node, {
    wrapper: ({ children }) => (
      <FeatureFlagsProvider manifest={appResourcePreviewFeatures}>{children}</FeatureFlagsProvider>
    )
  })

describe('AppResourceHome', () => {
  it('shows stored state and pending changes without exposing diagnostics to an unauthorized user', () => {
    // The BFF removes technical text for users without backend-detail access.
    setup({}, false, { ...app, failure: { ...app.failure, technical: null } })
    render(<AppResourceHome view='overview' />)
    expect(screen.getByText('Could not start the app')).toBeTruthy()
    expect(screen.getByText('Runtime update pending')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Diagnostics' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Inspect failure' })).toBeNull()
    expect(screen.queryByText('Boot failed.')).toBeNull()
    expect(screen.getAllByText('Runtime default')).toHaveLength(2)
    expect(screen.queryByRole('link', { name: 'Open viewer' })).toBeNull()
  })
  it('keeps foreign-owned app logs and workspace inaccessible in administrator view', () => {
    setup({ 'applications:view-logs': true }, true)
    render(
      <AppResourceHome view='diagnostics'>
        <AppTechnicalDetails />
      </AppResourceHome>
    )
    expect(screen.queryByText('Diagnostic log content')).toBeNull()
    expect(screen.queryByText('Startup timings')).toBeNull()
    expect(screen.queryByText('Resource usage')).toBeNull()
    expect(screen.queryByText('Backend details')).toBeNull()
    expect(screen.getByText('Diagnostics unavailable')).toBeTruthy()
  })
})

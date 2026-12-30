import type { ReactNode } from 'react'
import { render as renderWithProviders, screen, within } from '@testing-library/react'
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
  it('shows the activity the server supplies', () => {
    setup()
    render(
      <AppResourceHome view='activity'>
        <div>Scoped app audit grid</div>
      </AppResourceHome>
    )
    expect(screen.getByText('Scoped app audit grid')).toBeVisible()
  })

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
  it.each([
    { canUse: true, canReview: false, foreign: false },
    { canUse: false, canReview: true, foreign: false },
    { canUse: true, canReview: true, foreign: false },
    { canUse: true, canReview: true, foreign: true },
    { canUse: false, canReview: false, foreign: false }
  ])('links to authorized package destinations for $canUse/$canReview/$foreign', ({ canUse, canReview, foreign }) => {
    const id = '6d8b5e09-e4bf-4568-9aa9-0572237c04d3'
    const uploadedApkId = 'd1492403-93fd-441e-8c2c-de7d84d7da32'
    setup({ 'apks:review': canReview, 'applications:create': canUse }, foreign, {
      ...app,
      id,
      uploadedApkId,
      apkOriginalName: 'stockroom.apk'
    })
    render(<AppResourceHome view='overview' />)
    const file = screen.queryByRole('link', { name: 'stockroom.apk' })
    const reviewHref = `/registry/apks?app=${id}`
    if (canUse && !foreign)
      expect(file).toHaveAttribute('href', canReview ? reviewHref : `/registry/apks/${uploadedApkId}`)
    else expect(file).toBeNull()
    const review = screen.queryByRole('link', { name: 'Review APK' })
    if (canReview && !file) expect(review).toHaveAttribute('href', reviewHref)
    else expect(review).toBeNull()
  })
  it('leaves a steady lifecycle state in the heading without repeating it in a notice', () => {
    vi.mocked(useApplicationViewerApp).mockReturnValue({
      app: {
        ...app,
        status: 'running',
        running: true,
        lifecycleStage: 'ready',
        statusDetail: { ...app.statusDetail, title: 'Running', description: 'Android is ready.' },
        recreateContainerOnNextStart: false
      },
      permissions: {},
      isForeignOwnedApp: false
    } as ReturnType<typeof useApplicationViewerApp>)
    render(<AppResourceHome view='overview' />)
    expect(screen.getByText('Running', { exact: true })).toBeVisible()
    expect(screen.queryByText('Android is ready.')).toBeNull()
  })
  it('offers a direct failure investigation path for permitted users', () => {
    setup({ 'applications:view-logs': true, 'applications:view-backend-details': true })
    render(
      <AppResourceHome view='diagnostics'>
        <AppTechnicalDetails />
      </AppResourceHome>
    )
    expect(
      within(screen.getByRole('navigation', { name: 'App sections' })).getByRole('link', { name: 'Diagnostics' })
    ).toHaveAttribute('href', '/machines/android/app-1/diagnostics')
    expect(screen.getByText('Boot failed.')).toBeTruthy()
    expect(screen.getByText('Diagnostic log content')).toBeTruthy()
    // Topics run from live usage and startup to saved details, with the long log viewer last.
    const topics = [
      screen.getByText('Resource usage'),
      screen.getByText('Startup timings'),
      screen.getByText('Backend details'),
      screen.getByRole('heading', { name: 'Application logs' })
    ]
    for (const [index, topic] of topics.slice(1).entries())
      expect(topics[index].compareDocumentPosition(topic)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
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

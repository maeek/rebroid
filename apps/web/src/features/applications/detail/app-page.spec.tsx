import { useEffect, type ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AppViewerPage } from './app-page'
import { appResourcePreviewFeatures, previewApp } from './app-resource-preview-data'

const viewer = vi.hoisted(() => ({ mounted: vi.fn(), unmounted: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() })
}))
vi.mock('@/shared/model/recent-apps/recent-apps', async importOriginal => ({
  ...(await importOriginal<typeof import('@/shared/model/recent-apps/recent-apps')>()),
  rememberRecentApp: vi.fn()
}))
vi.mock('./app-viewer-pane', () => ({
  AppViewerPane: () => {
    useEffect(() => {
      viewer.mounted()
      return viewer.unmounted
    }, [])
    return null
  }
}))
vi.mock('./app-resource-home', () => ({
  AppResourceHome: ({ view, children }: { view: string; children: ReactNode }) => (
    <div>
      {view}: {children}
    </div>
  )
}))
vi.mock('./app-network-page', () => ({ AppNetworkPage: () => <div>network settings</div> }))

const page = () => (
  <FeatureFlagsProvider manifest={appResourcePreviewFeatures}>
    <AppViewerPage
      app={{ ...previewApp, id: 'app-1' }}
      permissions={{}}
      initialSettings={defaultOrchestratorUiSettings}
      currentOwnerUserId='ada'
      isAdmin
    >
      from the server
    </AppViewerPage>
  </FeatureFlagsProvider>
)

it('shows the section in the address and keeps the viewer mounted while it changes', () => {
  vi.mocked(usePathname).mockReturnValue('/machines/android/app-1')
  const { rerender } = render(page(), { wrapper: QueryClientWrapper })
  expect(screen.getByText('overview: from the server')).toBeVisible()

  vi.mocked(usePathname).mockReturnValue('/machines/android/app-1/network')
  rerender(page())
  expect(screen.getByText('network settings')).toBeVisible()

  vi.mocked(usePathname).mockReturnValue('/machines/android/app-1/activity')
  rerender(page())
  expect(screen.getByText('activity: from the server')).toBeVisible()

  expect(viewer.mounted).toHaveBeenCalledOnce()
  expect(viewer.unmounted).not.toHaveBeenCalled()
})

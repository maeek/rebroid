import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FeaturesPageLoading } from '@/features/platform/features/features-page'
import { OcrPageLoading } from '@/features/platform/pages/ocr/page-loading'
import { OrchestratorServiceSkeleton } from '@/features/platform/services/infrastructure-service-skeleton'
import { ServicesInventorySkeleton } from '@/features/platform/services/services-page-skeleton'
import { servicesPreviewManifest } from '@/features/platform/services/services-preview'
import { BackupsPageSkeleton } from '@/features/settings/backups/backups-page-skeleton'
import { CastingPageLoading } from '@/features/settings/casting/pages/casting/page-skeleton'
import {
  AiProviderEditPageSkeleton,
  AiProvidersPageSkeleton
} from '@/features/settings/orchestrator/ai-providers/ai-provider-page-skeletons'
import { PlatformRuntimePageSkeleton } from '@/features/settings/orchestrator/platform-runtime-page-skeleton'
import { ScheduledTasksPageSkeleton } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-page-skeleton'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/system/health',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('nextjs-toploader', () => ({ useTopLoader: () => ({ start: vi.fn(), done: vi.fn() }) }))

const renderLoading = (node: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeatureFlagsProvider manifest={servicesPreviewManifest()}>{node}</FeatureFlagsProvider>
    </QueryClientProvider>
  )

describe('platform destination loading states', () => {
  it('omits optional services known to be disabled', () => {
    renderLoading(<ServicesInventorySkeleton />)

    expect(screen.getAllByRole('link', { name: 'View details' })).toHaveLength(3)
  })

  it.each([
    ['runtime', PlatformRuntimePageSkeleton, 'Defaults', 'Runtime image', 'AdministrationAndroidDefaults'],
    ['scheduler', ScheduledTasksPageSkeleton, 'Maintenance tasks', 'Task', 'AdministrationSystemMaintenance tasks'],
    ['backups', BackupsPageSkeleton, 'Backups', 'Backup', 'AdministrationSystemBackups'],
    ['features', FeaturesPageLoading, 'Features', 'OCR perception', 'AdministrationSystemFeatures'],
    ['connections', ServicesInventorySkeleton, 'Health', 'Services', 'AdministrationSystemHealth'],
    ['providers', AiProvidersPageSkeleton, 'AI providers', 'Providers', 'AdministrationIntegrationsAI providers'],
    ['casting', CastingPageLoading, 'Display', 'Service', 'AdministrationAndroidDisplay'],
    ['ocr', OcrPageLoading, 'OCR', 'Text recognition', 'AdministrationIntegrationsOCR']
  ] as const)('renders the %s page chrome', (_, Component, title, content, breadcrumb) => {
    renderLoading(<Component />)

    expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible()
    expect(screen.getByText(content, { exact: true })).toBeVisible()
    expect(screen.getByRole('navigation', { name: 'breadcrumb' })).toHaveTextContent(breadcrumb)
  })

  it('names the orchestrator page under Health', () => {
    renderLoading(<OrchestratorServiceSkeleton />)

    expect(screen.getByRole('heading', { level: 1, name: 'Orchestrator' })).toBeVisible()
    expect(screen.getByRole('navigation', { name: 'breadcrumb' })).toHaveTextContent(
      'AdministrationSystemHealthOrchestrator'
    )
    expect(screen.queryByRole('searchbox', { name: 'Search services' })).toBeNull()
  })

  it('shows the provider connection, defaults and models loader without the provider list', () => {
    renderLoading(<AiProviderEditPageSkeleton />)

    expect(screen.getByRole('region', { name: 'Connection' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Models' })).toBeVisible()
    expect(screen.queryByRole('searchbox', { name: 'Search AI providers' })).toBeNull()
  })
})

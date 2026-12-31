import { useState } from 'react'
import type { ReactElement } from 'react'
import { fireEvent, render as renderTree, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { useApplicationViewerApp } from '@/features/applications/detail/application-viewer-context'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { updateApplicationAction } from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { actionOk } from '@/shared/actions/action-result'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AppManage } from './app-manage'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { AndroidApplication } from '@/shared/contracts/application'

const render = (ui: ReactElement) => renderTree(ui, { wrapper: QueryClientWrapper })

vi.mock('@/lib/http/bff', { spy: true })
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('@/features/applications/detail/application-viewer-context', () => ({ useApplicationViewerApp: vi.fn() }))
vi.mock('@/features/applications/detail/app-resource-navigation', () => ({
  AppResourceNavigation: () => <a href='/machines/android/preview-app'>Overview</a>
}))
vi.mock('@/features/applications/viewer/actions/app-viewer-actions', () => ({
  AppViewerActions: ({ startBlockedReason }: { startBlockedReason?: string }) =>
    startBlockedReason ? <p data-testid='start-blocked'>{startBlockedReason}</p> : null
}))
vi.mock('@/features/applications/domain/app-mapper', () => ({ mapAndroidApplicationToAppDefinition: vi.fn() }))
vi.mock('@/server/app-icons/actions/set-app-icon-action', () => ({ setAppIconAction: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/configuration/create-update-actions', () => ({
  updateApplicationAction: vi.fn(),
  updateApkAction: vi.fn()
}))
vi.mock('@/shared/model/media/icon-metadata', () => ({ optimizeIconFile: vi.fn() }))
vi.mock('@/server/orchestrator/platform/image-actions', () => ({
  listSelectableRuntimeImagesAction: vi.fn().mockResolvedValue([])
}))
vi.mock('@/shared/model/settings/use-resource-limit-bounds', () => ({
  useResourceLimitBounds: () => ({
    maxMemoryMb: 16384,
    maxCpuCpus: 8,
    hostMemoryBytes: 32 * 1024 ** 3,
    hostCpuCores: 12
  })
}))

const renderConfiguration = (savedIcon: string | null, settings: Partial<AppDefinition> = {}) => {
  vi.mocked(useApplicationViewerApp).mockImplementation(function useTestApplicationViewerApp() {
    const [app, setApp] = useState<AppDefinition | undefined>(() => ({ ...previewApp, icon: savedIcon, ...settings }))
    return {
      app: app!,
      setApp,
      permissions: {
        'applications:update-apk': true,
        'applications:change-resources': true,
        'applications:change-session-limit': true,
        'applications:change-container-args': true
      },
      initialSettings: defaultOrchestratorUiSettings,
      isForeignOwnedApp: false,
      canViewAuditActivity: false
    } as ReturnType<typeof useApplicationViewerApp>
  })
  return render(<AppManage />)
}

const saveButton = () => screen.getByRole('button', { name: 'Save changes' })

it('saves a new display size as runtime arguments that apply on the next start', async () => {
  const settings = {
    status: 'stopped' as const,
    containerArgs:
      'androidboot.redroid_width=1080 androidboot.redroid_height=2340 androidboot.redroid_dpi=440 androidboot.redroid_fps=30'
  }
  vi.mocked(updateApplicationAction).mockResolvedValue(actionOk({} as AndroidApplication))
  vi.mocked(mapAndroidApplicationToAppDefinition).mockReturnValue({ ...previewApp, ...settings })
  renderConfiguration(null, settings)

  fireEvent.click(screen.getByRole('radio', { name: 'Tablet' }))
  expect(screen.getByRole('region', { name: 'Unsaved changes' })).toHaveTextContent('Applies on next start')
  fireEvent.click(saveButton())

  await waitFor(() => expect(updateApplicationAction).toHaveBeenCalledOnce())
  const [, input] = vi.mocked(updateApplicationAction).mock.calls[0] ?? []
  expect(input?.containerArgs).toMatch(/^androidboot\.redroid_width=\d+ androidboot\.redroid_height=\d+/)
  expect(input?.containerArgs).not.toContain('redroid_width=1080 ')
  expect(input?.containerArgs).toContain('androidboot.redroid_fps=30')
})

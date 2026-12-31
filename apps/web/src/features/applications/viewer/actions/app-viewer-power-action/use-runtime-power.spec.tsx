import { useState, type PropsWithChildren } from 'react'
import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { ApplicationViewerContext } from '@/features/applications/detail/application-viewer-context'
import { viewerSettingsFromDefaults } from '@/features/applications/viewer/settings/viewer-settings'
import { requestApplicationStartAction } from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { useRuntimePower } from './use-runtime-power'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  deleteApplicationProfileAction: vi.fn(),
  recreateApplicationAction: vi.fn(),
  requestApplicationStartAction: vi.fn(),
  requestApplicationStopAction: vi.fn()
}))

const stopped: AppDefinition = { ...previewApp, status: 'stopped', lifecycleStage: 'stopped', running: false }
const everything: PermissionMap = {
  'applications:start': true,
  'applications:stop': true,
  'applications:switch-profile': true
}
const started = actionOk({ status: 'provisioning' as const, lifecycleStage: 'queued' as const, message: null })
const refused = actionError({ code: 'upstream_error', message: 'The server is low on disk space.' })

const renderPower = (initial: AppDefinition, permissions = everything) => {
  let change: (app: AppDefinition) => void = () => undefined
  const Wrapper = ({ children }: PropsWithChildren) => {
    const [app, setApp] = useState<AppDefinition | undefined>(initial)
    change = setApp
    return (
      <ApplicationViewerContext.Provider
        value={{
          app,
          setApp,
          canAttach: true,
          canStartCurrentApp: true,
          isForeignOwnedApp: false,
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
        {children}
      </ApplicationViewerContext.Provider>
    )
  }
  const { result } = renderHook(() => useRuntimePower(), { wrapper: Wrapper })
  const choose = (key: string) =>
    act(async () => result.current.menuActions.find(action => action.key === key)?.onSelect())
  return { power: result, choose, change: (app: AppDefinition) => act(async () => change(app)) }
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
})

it('starts with the chosen profile, and keeps the start when the browser cannot remember the profile', async () => {
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('Storage unavailable')
  })
  vi.mocked(requestApplicationStartAction).mockResolvedValueOnce(refused).mockResolvedValueOnce(started)
  const { power } = renderPower(stopped)
  await act(async () => power.current.onPrimaryAction())
  expect(power.current.dialog).toBe('start')
  act(() => power.current.profile.setProfileName(' Work '))

  await act(async () => power.current.confirm('start'))
  expect(power.current.dialog).toBe('start')
  expect(write).not.toHaveBeenCalled()

  await act(async () => power.current.confirm('start'))
  expect(power.current.dialog).toBeNull()
  expect(power.current.app?.status).toBe('provisioning')
  expect(requestApplicationStartAction).toHaveBeenLastCalledWith(stopped.id, {
    profileMode: 'persistent',
    profileName: 'Work'
  })
  expect(write).toHaveBeenCalledExactlyOnceWith(
    `rebroid.app-profiles.${stopped.id}`,
    '[{"mode":"persistent","name":"Work"}]'
  )
})

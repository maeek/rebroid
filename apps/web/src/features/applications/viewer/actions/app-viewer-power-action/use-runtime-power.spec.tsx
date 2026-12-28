import { useState, type PropsWithChildren } from 'react'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { ApplicationViewerContext } from '@/features/applications/detail/application-viewer-context'
import { viewerSettingsFromDefaults } from '@/features/applications/viewer/settings/viewer-settings'
import { toastFailure } from '@/hooks/use-toast'
import {
  recreateApplicationAction,
  requestApplicationStartAction,
  requestApplicationStopAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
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
const running: AppDefinition = { ...previewApp, status: 'running', lifecycleStage: 'ready', running: true }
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
afterEach(() => vi.restoreAllMocks())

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

it('starts at once for an account that may not choose the profile', async () => {
  vi.mocked(requestApplicationStartAction).mockResolvedValueOnce(started)
  const { power } = renderPower(stopped, { 'applications:start': true })
  await act(async () => power.current.onPrimaryAction())
  expect(power.current.dialog).toBeNull()
  expect(requestApplicationStartAction).toHaveBeenCalledExactlyOnceWith(stopped.id)
})

it('runs one action at a time, and keeps its dialog when it fails', async () => {
  const answer = Promise.withResolvers<typeof refused>()
  vi.mocked(requestApplicationStopAction).mockReturnValueOnce(answer.promise)
  const { power, choose, change } = renderPower(running)
  await choose('stop')
  await act(async () => {
    power.current.confirm('stop')
    power.current.confirm('restart')
  })
  expect(requestApplicationStopAction).toHaveBeenCalledExactlyOnceWith(running.id, undefined)
  await change({ ...running, lifecycleStage: 'stopping' })
  expect(power.current).toMatchObject({ dialog: 'stop', runningAction: 'stop', isWorking: true, canRunPrimary: true })
  await change(running)
  await act(async () => answer.resolve(refused))
  expect(power.current).toMatchObject({ dialog: 'stop', runningAction: undefined, isWorking: false })
})

it.each([
  ['start-defaults', 'start', stopped, 'Could not start app'],
  ['stop', 'stop', running, 'Could not stop app'],
  ['restart', 'restart', running, 'Could not restart app'],
  ['recreate', 'recreate', stopped, 'Could not recreate runtime']
] as const)('says what failed for %s', async (key, action, app, title) => {
  vi.mocked(requestApplicationStartAction).mockResolvedValue(refused)
  vi.mocked(requestApplicationStopAction).mockResolvedValue(refused)
  vi.mocked(recreateApplicationAction).mockResolvedValue(refused)
  const { power, choose } = renderPower(app)
  await choose(key)
  if (power.current.dialog) await act(async () => power.current.confirm(action))
  expect(toastFailure).toHaveBeenCalledOnce()
  expect(vi.mocked(toastFailure).mock.calls[0]?.[1]).toBe(title)
})

it('does not start a device whose stop for a restart was refused', async () => {
  vi.mocked(requestApplicationStopAction).mockResolvedValueOnce(refused)
  const { power, choose } = renderPower(running)
  await choose('restart')
  await act(async () => power.current.confirm('restart'))
  expect(requestApplicationStopAction).toHaveBeenCalledExactlyOnceWith(running.id, { restart: true })
  expect(requestApplicationStartAction).not.toHaveBeenCalled()
  expect(power.current.dialog).toBe('restart')
})

it('recreates the runtime only after its dialog was confirmed', async () => {
  vi.mocked(recreateApplicationAction).mockResolvedValueOnce(actionOk({} as never))
  const { power, choose } = renderPower(stopped)
  await choose('recreate')
  expect(power.current.dialog).toBe('recreate')
  expect(recreateApplicationAction).not.toHaveBeenCalled()
  await act(async () => power.current.confirm('recreate'))
  expect(recreateApplicationAction).toHaveBeenCalledExactlyOnceWith(stopped.id)
  expect(power.current.dialog).toBeNull()
})

it('has one dialog open, and hides the choice of a profile once the device runs', async () => {
  const { power, choose, change } = renderPower(stopped)
  await choose('start-profile')
  expect(power.current.dialog).toBe('start')
  await change(running)
  expect(power.current.dialog).toBeNull()
  await choose('restart')
  expect(power.current.dialog).toBe('restart')
  act(() => power.current.closeDialog())
  expect(power.current.dialog).toBeNull()
})

it('is busy while the server still changes the device', () => {
  expect(renderPower({ ...running, lifecycleStage: 'stopping' }).power.current).toMatchObject({
    isWorking: true,
    runningAction: undefined
  })
})

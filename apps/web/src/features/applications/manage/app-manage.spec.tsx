import { useState } from 'react'
import type { ReactElement } from 'react'
import { fireEvent, render as renderTree, screen, within, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { useApplicationViewerApp } from '@/features/applications/detail/application-viewer-context'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { getBff } from '@/lib/http/bff'
import { setAppIconAction } from '@/server/app-icons/actions/set-app-icon-action'
import {
  updateApkAction,
  updateApplicationAction
} from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { optimizeIconFile } from '@/shared/model/media/icon-metadata'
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

const replacement = 'data:image/png;base64,AQ=='
const originalUrl = '/api/device-icons/preview-app'
const updatedUrl = `${originalUrl}?v=updated`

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

const chooseIcon = () => {
  vi.mocked(optimizeIconFile).mockResolvedValue(replacement)
  fireEvent.change(screen.getByLabelText('App icon', { exact: true }), {
    target: { files: [new File(['image'], 'icon.png', { type: 'image/png' })] }
  })
}

const saveButton = () => screen.getByRole('button', { name: 'Save changes' })
const querySaveButton = () => screen.queryByRole('button', { name: 'Save changes' })

it('has no Save until something changes', () => {
  renderConfiguration(originalUrl)
  expect(querySaveButton()).toBeNull()
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Renamed' } })
  expect(saveButton()).toBeEnabled()
  expect(screen.getByRole('region', { name: 'Unsaved changes' })).toHaveTextContent('1 unsaved change')
})

it('blocks starting the device until unsaved changes are saved or discarded', () => {
  renderConfiguration(originalUrl)
  expect(screen.queryByTestId('start-blocked')).toBeNull()
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Renamed' } })
  expect(screen.getByTestId('start-blocked')).toHaveTextContent('Save or discard your changes')
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: previewApp.name } })
  expect(screen.queryByTestId('start-blocked')).toBeNull()
})

it.each([null, originalUrl])('stages an icon upload or replacement and publishes it on Save (%s)', async savedIcon => {
  vi.mocked(setAppIconAction).mockResolvedValue(actionOk(updatedUrl))
  renderConfiguration(savedIcon)

  chooseIcon()
  expect(await screen.findByRole('button', { name: 'Undo icon change' })).toBeVisible()
  expect(setAppIconAction).not.toHaveBeenCalled()

  fireEvent.click(saveButton())
  expect(setAppIconAction).toHaveBeenCalledWith(previewApp.id, replacement)
  expect(updateApplicationAction).not.toHaveBeenCalled()
  expect(await screen.findByText('Changes saved')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Remove icon' })).toBeVisible()
})

it('can discard a staged icon removal or save it to restore the default icon', async () => {
  vi.mocked(setAppIconAction).mockResolvedValue(actionOk(null))
  renderConfiguration(originalUrl)
  fireEvent.click(screen.getByRole('button', { name: 'Remove icon' }))
  expect(screen.getByRole('button', { name: 'Undo icon change' })).toBeVisible()
  expect(setAppIconAction).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
  expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Leave page' }))
  expect(await screen.findByRole('button', { name: 'Remove icon' })).toBeVisible()
  expect(setAppIconAction).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Remove icon' }))
  fireEvent.click(saveButton())
  expect(setAppIconAction).toHaveBeenCalledWith(previewApp.id, null)
  expect(await screen.findByText('Changes saved')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Remove icon' })).toBeNull()
})

it('keeps a failed icon change for retry without resubmitting saved settings', async () => {
  vi.mocked(setAppIconAction)
    .mockResolvedValueOnce(actionError({ message: 'Could not save the icon.' }))
    .mockResolvedValueOnce(actionOk(updatedUrl))
  vi.mocked(updateApplicationAction).mockResolvedValue(actionOk({} as AndroidApplication))
  vi.mocked(mapAndroidApplicationToAppDefinition).mockReturnValue({ ...previewApp, name: 'Renamed' })
  renderConfiguration(originalUrl)
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Renamed' } })
  chooseIcon()
  expect(await screen.findByRole('button', { name: 'Undo icon change' })).toBeVisible()

  fireEvent.click(saveButton())
  expect(
    await screen.findByText('Other settings were saved. Something went wrong. Could not save the icon.')
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Undo icon change' })).toBeVisible()
  fireEvent.click(saveButton())
  expect(await screen.findByText('Changes saved')).toBeVisible()
  expect(updateApplicationAction).toHaveBeenCalledOnce()
  expect(setAppIconAction).toHaveBeenCalledTimes(2)
})

it.each([
  ['Inactivity timeout', '86401', /Enter a value of 86400 or less/],
  ['Inactivity timeout', '', /Enter a value\./],
  ['RAM limit', '32768', /Enter a value of 16384 or less/],
  ['CPU limit', '0.15', /Enter a value in increments of 0\.1/]
])('blocks Save when %s is set to %s', (label, value, message) => {
  renderConfiguration(null)
  const input = screen.getByRole('spinbutton', { name: label })

  fireEvent.change(input, { target: { value } })
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveAccessibleDescription(message)
  expect(saveButton()).toBeDisabled()
  fireEvent.click(saveButton())
  expect(updateApplicationAction).not.toHaveBeenCalled()
})

it('sends only the name when renaming an app with existing limits', async () => {
  const settings = { cpuLimitCpus: 16, memoryLimitMb: 4096, containerArgs: 'androidboot.redroid_fps=30' }
  vi.mocked(updateApplicationAction).mockResolvedValue(actionOk({} as AndroidApplication))
  vi.mocked(mapAndroidApplicationToAppDefinition).mockReturnValue({ ...previewApp, ...settings, name: 'New name' })
  renderConfiguration(null, settings)
  const cpu = screen.getByRole('spinbutton', { name: 'CPU limit' })
  expect(cpu).toHaveValue(16)
  fireEvent.blur(cpu)
  expect(cpu).toHaveValue(16)
  expect(cpu).not.toHaveAttribute('aria-invalid', 'true')

  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'New name' } })
  fireEvent.click(saveButton())

  expect(updateApplicationAction).toHaveBeenCalledExactlyOnceWith(previewApp.id, { name: 'New name' })
  expect(await screen.findByText('Changes saved')).toBeVisible()
})

it('clears a saved limit and omits a reverted or already blank limit', async () => {
  const settings = { cpuLimitCpus: 2, memoryLimitMb: 4096 }
  vi.mocked(updateApplicationAction).mockResolvedValue(actionOk({} as AndroidApplication))
  vi.mocked(mapAndroidApplicationToAppDefinition).mockReturnValue({ ...previewApp, ...settings, memoryLimitMb: null })
  renderConfiguration(null, settings)
  const cpu = screen.getByRole('spinbutton', { name: 'CPU limit' })
  const ram = screen.getByRole('spinbutton', { name: 'RAM limit' })

  fireEvent.change(cpu, { target: { value: '' } })
  expect(cpu).toHaveAccessibleDescription(/Unsaved change/)
  expect(saveButton()).toBeEnabled()
  fireEvent.change(cpu, { target: { value: '2.0' } })
  expect(cpu).not.toHaveAccessibleDescription(/Unsaved change/)
  expect(querySaveButton()).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Reset RAM limit to default' }))
  expect(ram).toHaveValue(null)
  expect(ram).toHaveAccessibleDescription(/Unsaved change/)
  fireEvent.click(saveButton())

  expect(updateApplicationAction).toHaveBeenCalledExactlyOnceWith(previewApp.id, { memoryLimitMb: null })
  expect(await screen.findByText('Changes saved')).toBeVisible()
  expect(ram).not.toHaveAccessibleDescription(/Unsaved change/)
})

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

it.each(['running', 'stopped'] as const)(
  'stages a library APK on a %s device and applies it with Save',
  async status => {
    const selected = {
      id: 'replacement',
      originalName: 'upgrade.apk',
      packageName: 'com.example.upgrade',
      displayName: 'Upgrade',
      sha256: 'f'.repeat(64),
      sizeBytes: 1024,
      isShared: true
    }
    vi.mocked(getBff).mockResolvedValueOnce([selected]).mockResolvedValueOnce(selected)
    vi.mocked(updateApkAction).mockResolvedValueOnce(
      actionError({ code: 'conflict', message: 'The selected APK is blocked.' })
    )
    renderConfiguration(null, { status })
    expect(screen.getByText('inventory.apk')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'From library' }))
    const picker = within(screen.getByRole('dialog', { name: 'Choose a saved APK' }))
    fireEvent.click(await picker.findByRole('option', { name: /Upgrade/ }))
    fireEvent.click(picker.getByRole('button', { name: 'Use APK' }))

    expect(await screen.findByText('upgrade.apk')).toBeVisible()
    expect(screen.getByRole('region', { name: 'Unsaved changes' })).toHaveTextContent(
      status === 'running' ? 'APK installs right after saving' : 'APK installs on next start'
    )
    expect(updateApkAction).not.toHaveBeenCalled()
    fireEvent.click(saveButton())
    await waitFor(() => expect(updateApkAction).toHaveBeenCalledExactlyOnceWith(previewApp.id, selected.id))
    expect(
      await screen.findByText('It changed or is in use. Refresh and try again. The selected APK is blocked.')
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible()
  }
)

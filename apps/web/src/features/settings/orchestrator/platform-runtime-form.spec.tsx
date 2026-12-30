import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { ActionResultError } from '@/shared/actions/action-result'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import {
  resetOrchestratorUiSettings,
  saveOrchestratorUiSettings
} from '@/shared/model/settings/use-orchestrator-ui-settings'
import { PlatformRuntimePageClient } from './pages/platform-runtime/page-client'
import { PlatformRuntimeForm } from './platform-runtime-form'

vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() })
}))

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/shared/model/settings/use-orchestrator-ui-settings', () => ({
  saveOrchestratorUiSettings: vi.fn(),
  resetOrchestratorUiSettings: vi.fn()
}))

const initialSettings = { ...defaultOrchestratorUiSettings, removeDataOnDelete: false }
const saveButton = () => screen.getByRole('button', { name: 'Save changes' })
const querySaveButton = () => screen.queryByRole('button', { name: 'Save changes' })
const discardButton = () => screen.getByRole('button', { name: 'Discard' })

const renderForm = () =>
  render(
    <PlatformRuntimeForm
      images={[]}
      initialSettings={initialSettings}
      appliedRenderingSettings={[{ mode: 'host', renderDevice: '/dev/dri/renderD128' }, null]}
    />
  )
beforeEach(() => {
  vi.clearAllMocks()
})

describe('Runtime defaults workflow', () => {
  it('retains an existing draft through an outage and resumes editing after recovery', () => {
    const data = {
      images: { value: { ok: true as const, data: [] } },
      initialSettings,
      appliedRenderingSettings: { value: [] }
    }
    const { rerender } = render(<PlatformRuntimePageClient data={data} />)
    const registry = screen.getByLabelText('Image registry')
    fireEvent.change(registry, { target: { value: 'registry.example' } })
    rerender(<PlatformRuntimePageClient data={null} />)
    expect(registry).toHaveValue('registry.example')
    expect(registry).toBeDisabled()
    expect(saveButton()).toBeDisabled()
    expect(screen.getByText('Runtime defaults could not be refreshed')).toBeVisible()
    rerender(
      <PlatformRuntimePageClient data={{ ...data, initialSettings: { ...initialSettings, maxApkUploadSizeMb: 128 } }} />
    )
    expect(registry).toHaveValue('registry.example')
    expect(registry).toBeEnabled()
    expect(screen.getByLabelText('Max APK size')).toHaveValue(128)
    expect(saveButton()).toBeEnabled()
  })

  it('shows rendering settings in the defaults form and lets users discard local changes', async () => {
    renderForm()
    const registry = await screen.findByLabelText('Image registry')
    const form = screen.getByRole('form', { name: 'Runtime defaults' })
    const rendering = within(form).getByRole('region', { name: 'Rendering' })
    expect(within(rendering).getByRole('radio', { name: 'Software' })).toBeChecked()
    expect(screen.queryByRole('region', { name: 'Connection' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull()
    fireEvent.change(registry, { target: { value: 'registry.example:5000' } })
    expect(screen.getByRole('region', { name: 'Unsaved changes' })).toHaveTextContent('1 unsaved change')
    expect(saveButton()).toBeEnabled()
    fireEvent.click(discardButton())
    expect(registry).toHaveValue('')
    expect(registry).not.toHaveAccessibleDescription(/Unsaved change/)
    expect(querySaveButton()).toBeNull()
    expect(saveOrchestratorUiSettings).not.toHaveBeenCalled()
    expect(resetOrchestratorUiSettings).not.toHaveBeenCalled()
  })

  it('saves stop cleanup independently of the deletion policy', async () => {
    vi.mocked(saveOrchestratorUiSettings).mockResolvedValue({ ...initialSettings, removeRuntimeOnStop: true })
    renderForm()
    const lifecycle = screen.getByRole('region', { name: 'Lifecycle' })
    const toggle = within(lifecycle).getByRole('switch', { name: 'Free Docker resources when an app stops' })
    expect(toggle).not.toBeChecked()
    expect(toggle).toHaveAccessibleDescription(/Persistent profiles are retained/)
    fireEvent.click(toggle)
    fireEvent.click(saveButton())
    await waitFor(() =>
      expect(saveOrchestratorUiSettings).toHaveBeenCalledExactlyOnceWith({ removeRuntimeOnStop: true })
    )
    expect(await screen.findByText('Changes saved')).toBeVisible()
    expect(querySaveButton()).toBeNull()
    expect(toggle).toBeChecked()
    const dangerZone = screen.getByRole('region', { name: 'Danger zone' })
    expect(within(dangerZone).getByRole('switch', { name: 'Delete app data when an app is removed' })).not.toBeChecked()
  })

  it('saves runtime defaults without resending hidden service settings', async () => {
    vi.mocked(saveOrchestratorUiSettings).mockResolvedValue({ ...initialSettings, maxApkUploadSizeMb: 256 })
    renderForm()
    const limit = await screen.findByLabelText('Max APK size')
    fireEvent.change(limit, { target: { value: '256' } })
    expect(limit).toHaveAccessibleDescription(/Unsaved change/)
    fireEvent.submit(screen.getByRole('form', { name: 'Runtime defaults' }))
    await waitFor(() => expect(saveOrchestratorUiSettings).toHaveBeenCalledWith({ maxApkUploadSizeMb: 256 }))
    expect(await screen.findByText('Changes saved')).toBeVisible()
    expect(limit).toHaveValue(256)
    expect(limit).not.toHaveAccessibleDescription(/Unsaved change/)
    fireEvent.change(limit, { target: { value: '300' } })
    fireEvent.click(discardButton())
    expect(limit).toHaveValue(256)
  })

  it.each(['click', 'Enter'] as const)('saves a manually entered default image selected with %s', async selection => {
    const defaultContainerImage = 'registry.example:5000/android/redroid:14'
    vi.mocked(saveOrchestratorUiSettings).mockResolvedValue({ ...initialSettings, defaultContainerImage })
    renderForm()

    const image = screen.getByRole('combobox', { name: 'Default image' })
    fireEvent.click(image)
    fireEvent.input(image, { target: { value: defaultContainerImage }, inputType: 'insertText' })
    const option = await screen.findByRole('option', { name: /Use this image reference/ })
    expect(option).toHaveTextContent(defaultContainerImage)
    if (selection === 'click') fireEvent.click(option)
    else fireEvent.keyDown(image, { key: 'Enter' })

    expect(image).toHaveValue(defaultContainerImage)
    fireEvent.click(saveButton())
    await waitFor(() => expect(saveOrchestratorUiSettings).toHaveBeenCalledExactlyOnceWith({ defaultContainerImage }))
    expect(await screen.findByText('Changes saved')).toBeVisible()
  })

  it('enters the inactivity timeout in minutes and saves it in seconds', async () => {
    vi.mocked(saveOrchestratorUiSettings).mockResolvedValue({
      ...initialSettings,
      defaultInactivityTimeoutSeconds: 1800
    })
    renderForm()
    const timeout = screen.getByRole('spinbutton', { name: 'Stop inactive apps after' })
    expect(timeout).toHaveValue(initialSettings.defaultInactivityTimeoutSeconds / 60)
    fireEvent.change(timeout, { target: { value: '30' } })
    fireEvent.click(saveButton())
    await waitFor(() =>
      expect(saveOrchestratorUiSettings).toHaveBeenCalledExactlyOnceWith({ defaultInactivityTimeoutSeconds: 1800 })
    )
  })

  it('keeps devices running until someone stops them and saves -1', async () => {
    vi.mocked(saveOrchestratorUiSettings).mockResolvedValue({
      ...initialSettings,
      defaultInactivityTimeoutSeconds: -1
    })
    renderForm()
    const keepRunning = screen.getByRole('switch', { name: 'Keep devices running' })
    const timeout = screen.getByRole('spinbutton', { name: 'Stop inactive apps after' })
    expect(keepRunning).not.toBeChecked()
    fireEvent.click(keepRunning)
    expect(keepRunning).toBeChecked()
    expect(timeout).toBeDisabled()
    expect(timeout).toHaveValue(initialSettings.defaultInactivityTimeoutSeconds / 60)
    fireEvent.click(saveButton())
    await waitFor(() =>
      expect(saveOrchestratorUiSettings).toHaveBeenCalledExactlyOnceWith({ defaultInactivityTimeoutSeconds: -1 })
    )
    expect(await screen.findByText('Changes saved')).toBeVisible()
    expect(keepRunning).toBeChecked()
    expect(timeout).toBeDisabled()
  })

  it('turns keep running off with the platform default timeout', () => {
    render(
      <PlatformRuntimeForm
        images={[]}
        initialSettings={{ ...initialSettings, defaultInactivityTimeoutSeconds: -1 }}
        appliedRenderingSettings={null}
      />
    )
    const keepRunning = screen.getByRole('switch', { name: 'Keep devices running' })
    const timeout = screen.getByRole('spinbutton', { name: 'Stop inactive apps after' })
    expect(keepRunning).toBeChecked()
    expect(timeout).toBeDisabled()
    fireEvent.click(keepRunning)
    expect(timeout).toBeEnabled()
    expect(timeout).toHaveValue(defaultOrchestratorUiSettings.defaultInactivityTimeoutSeconds / 60)
    expect(screen.getByRole('region', { name: 'Unsaved changes' })).toHaveTextContent('1 unsaved change')
  })

  it('points Docker cleanup to maintenance tasks instead of running it here', () => {
    renderForm()
    const cleanup = screen.getByRole('region', { name: 'Docker cleanup' })
    expect(within(cleanup).getByRole('link', { name: 'Open maintenance tasks' })).toHaveAttribute(
      'href',
      '/admin/system/maintenance-tasks'
    )
    expect(screen.queryByRole('button', { name: /Clean up/ })).toBeNull()
  })

  it('validates the GPU device and saves rendering and app defaults in one request', async () => {
    const androidRendering = { mode: 'host', renderDevice: '/dev/dri/renderD128' } as const
    vi.mocked(saveOrchestratorUiSettings)
      .mockRejectedValueOnce(
        new ActionResultError({
          message: 'Settings unavailable',
          code: 'upstream_unavailable',
          requestId: 'gpu-save-1'
        })
      )
      .mockResolvedValueOnce({ ...initialSettings, androidRendering, maxApkUploadSizeMb: 256 })
    renderForm()
    expect(screen.queryByRole('textbox', { name: /GPU render device/ })).toBeNull()
    expect(screen.getByText('1 runtime needs a restart')).toBeVisible()
    expect(screen.getByText('1 runtime not recorded')).toBeVisible()

    fireEvent.click(screen.getByRole('radio', { name: 'Host GPU' }))
    const device = await screen.findByRole('textbox', { name: /GPU render device/ })
    expect(saveButton()).toBeDisabled()
    fireEvent.change(device, { target: { value: '/dev/sda' } })
    expect(device).toHaveAttribute('aria-invalid', 'true')
    expect(saveButton()).toBeDisabled()
    expect(discardButton()).toBeEnabled()
    fireEvent.submit(screen.getByRole('form', { name: 'Runtime defaults' }))
    expect(saveOrchestratorUiSettings).not.toHaveBeenCalled()

    fireEvent.change(device, { target: { value: androidRendering.renderDevice } })
    const limit = screen.getByRole('spinbutton', { name: 'Max APK size' })
    fireEvent.change(limit, { target: { value: '256' } })
    expect(screen.getByRole('region', { name: 'Unsaved changes' })).toHaveTextContent('2 unsaved changes')
    fireEvent.click(saveButton())
    const dialog = await screen.findByRole('dialog', { name: 'Save Android rendering changes?' })
    expect(dialog).toHaveAccessibleDescription(/Stop and start affected devices.*Temporary container data may be lost/)
    const recovery = within(dialog).getByText(/Restart display service/)
    expect(recovery).not.toBeVisible()
    fireEvent.click(within(dialog).getByText('ADB recovery steps'))
    expect(recovery).toBeVisible()
    expect(saveOrchestratorUiSettings).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(device).toHaveValue(androidRendering.renderDevice)
    expect(saveOrchestratorUiSettings).not.toHaveBeenCalled()
    fireEvent.click(saveButton())
    const confirm = await screen.findByRole('button', { name: 'Save rendering change' })
    fireEvent.click(confirm)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'danger' })))
    expect(device).toHaveValue(androidRendering.renderDevice)
    expect(limit).toHaveValue(256)
    fireEvent.click(confirm)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(saveOrchestratorUiSettings).toHaveBeenNthCalledWith(2, { androidRendering, maxApkUploadSizeMb: 256 })
    expect(screen.queryByText('1 runtime needs a restart')).toBeNull()
    expect(screen.getByText('1 runtime not recorded')).toBeVisible()
    expect(screen.getByText(/Hardware rendering is unverified\./)).toBeVisible()

    fireEvent.change(device, { target: { value: '/dev/dri/renderD129' } })
    fireEvent.click(discardButton())
    expect(device).toHaveValue(androidRendering.renderDevice)
  })

  it('retains drafts after failed saves and server revalidation', async () => {
    vi.mocked(saveOrchestratorUiSettings).mockRejectedValue(new Error('Settings unavailable'))
    const { rerender } = renderForm()
    const registry = await screen.findByLabelText('Image registry')
    fireEvent.change(registry, { target: { value: 'registry.example' } })
    rerender(
      <PlatformRuntimeForm
        images={[]}
        initialSettings={{ ...initialSettings, appListRefreshIntervalSeconds: 10 }}
        appliedRenderingSettings={[]}
      />
    )
    expect(registry).toHaveValue('registry.example')
    fireEvent.submit(screen.getByRole('form', { name: 'Runtime defaults' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'danger' })))
    expect(registry).toHaveValue('registry.example')
    expect(registry).toHaveAccessibleDescription(/Unsaved change/)
    expect(saveButton()).toBeEnabled()
  })

  it('restores defaults only after explaining the service scope and confirming', async () => {
    vi.mocked(resetOrchestratorUiSettings).mockResolvedValue(initialSettings)
    renderForm()
    await screen.findByLabelText('Image registry')
    const dangerZone = screen.getByRole('region', { name: 'Danger zone' })
    fireEvent.click(within(dangerZone).getByRole('button', { name: 'Restore defaults' }))
    const dialog = await screen.findByRole('dialog', { name: 'Restore runtime defaults?' })
    expect(dialog).toHaveAccessibleDescription(/service connections/)
    expect(resetOrchestratorUiSettings).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore defaults' }))
    await waitFor(() => expect(resetOrchestratorUiSettings).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('switch', { name: 'Delete app data when an app is removed' })).not.toBeChecked()
    expect(querySaveButton()).toBeNull()
  })
})

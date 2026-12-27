import type { ComponentProps, ReactElement } from 'react'
import { act, fireEvent, render as renderTree, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadApkWithFeedback } from '@/features/applications/apks/upload-apk-with-feedback'
import {
  EgressRouteApiProvider,
  type EgressRouteApi
} from '@/features/applications/components/egress-route/egress-route-api'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { submitCreateApplicationAction } from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { optimizeIconFile } from '@/shared/model/media/icon-metadata'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { appResourcePreviewFeatures } from '../detail/app-resource-preview-data'
import { CreateAppForm } from './create-app-form'
import { getInitialCreateAppFormValues } from './create-app-form-model'
import type { UploadedApk } from '@/shared/contracts/application'
import type { PlatformImage } from '@/shared/contracts/platform'

const render = (ui: ReactElement) => renderTree(ui, { wrapper: QueryClientWrapper })

const { push, refresh, topLoader } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  topLoader: { start: vi.fn(), setProgress: vi.fn(), done: vi.fn() }
}))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ push, refresh })
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('nextjs-toploader', () => ({
  useTopLoader: () => topLoader
}))
vi.mock('@/server/orchestrator/applications/actions/configuration/create-update-actions', () => ({
  submitCreateApplicationAction: vi.fn()
}))
vi.mock('@/features/applications/apks/upload-apk-with-feedback', () => {
  const upload = vi.fn()
  return { uploadApkWithFeedback: upload, useUploadApkWithFeedback: () => upload }
})
vi.mock('@/shared/model/media/icon-metadata', () => ({ optimizeIconFile: vi.fn() }))
vi.mock('@/shared/model/settings/use-orchestrator-ui-settings', () => ({
  useOrchestratorUiSettings: (settings: unknown) => settings
}))
vi.mock('@/shared/model/settings/use-resource-limit-bounds', () => ({
  useResourceLimitBounds: () => ({
    maxMemoryMb: 16384,
    maxCpuCpus: 8,
    hostMemoryBytes: 32 * 1024 ** 3,
    hostCpuCores: 12
  })
}))

const playDependentApk: UploadedApk = {
  id: 'apk-1',
  ownerUserId: null,
  isShared: false,
  originalName: 'app.apk',
  sha256: '',
  sizeBytes: 10,
  extractedIconDataUrl: null,
  displayName: 'Android app',
  packageName: null,
  googlePlayServices: { verdict: 'required', evidence: ['manifest_gms_version'], analysisVersion: 1 },
  createdAt: '',
  updatedAt: ''
}

const renderForm = (firewallEnabled = false, formProps: Partial<ComponentProps<typeof CreateAppForm>> = {}) =>
  render(
    <FeatureFlagsProvider
      manifest={{
        ...appResourcePreviewFeatures,
        features: appResourcePreviewFeatures.features.map(feature =>
          feature.key === 'feature.firewall'
            ? { ...feature, enabled: firewallEnabled, effective: firewallEnabled }
            : feature
        )
      }}
    >
      <CreateAppForm
        images={[]}
        initialSettings={defaultOrchestratorUiSettings}
        permissions={{
          'applications:change-resources': true,
          'applications:change-session-limit': true,
          'applications:configure-egress': true,
          'applications:use-internet': true,
          'applications:upload-apk': true
        }}
        canBuildImages={false}
        {...formProps}
      />
    </FeatureFlagsProvider>
  )

describe('Create app failure feedback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(submitCreateApplicationAction).mockReset()
  })

  it('hides the networking row and omits policy fields when Firewall is disabled', async () => {
    vi.mocked(submitCreateApplicationAction).mockResolvedValueOnce(
      actionOk({ id: '6d8b5e09-e4bf-4568-9aa9-0572237c04d3' })
    )
    renderForm()
    expect(screen.queryByText('Network access')).toBeNull()
    expect(screen.queryByText('Networking')).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Tablet' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create device' }))

    await waitFor(() => expect(submitCreateApplicationAction).toHaveBeenCalledTimes(1))
    const input = vi.mocked(submitCreateApplicationAction).mock.calls[0][0]
    expect(input).not.toHaveProperty('networkPolicyEnabled')
    expect(input).not.toHaveProperty('networkPolicyAllowCidrs')
  })

  it('explains why creating with Firewall disabled requires more access', () => {
    renderForm(false, { permissions: {} })
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Phone' } })
    expect(screen.getByText('Internet access permission required')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Create device' })).toBeDisabled()
  })

  it('shows network controls when Firewall and egress configuration are available', () => {
    renderForm(true)
    expect(screen.getByRole('heading', { name: 'Android environment' })).toBeVisible()
    expect(screen.getByText('Approved destinations only')).toBeVisible()
    expect(screen.queryByRole('radio', { name: /Approved destinations only/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Change networking' }))
    expect(screen.getByRole('heading', { name: 'Network access' })).toBeVisible()
    expect(screen.getByRole('radio', { name: /Approved destinations only/ })).toBeChecked()
    expect(screen.getByRole('textbox', { name: 'Add IPv4 destination' })).toBeVisible()
    expect(screen.getByRole('complementary', { name: 'New device summary' })).toHaveTextContent('Approved traffic only')
  })

  it.each([
    { capability: true, expected: /The APK needs them and the selected image has them/ },
    {
      capability: false,
      expected: /does not include Google Play services.*Ask an administrator for a compatible runtime image/
    },
    { capability: null, expected: /could not confirm whether this runtime image includes Google Play services/ }
  ])(
    'shows confirmed or unknown compatibility for the actual default to a restricted creator ($capability)',
    ({ capability, expected }) => {
      renderForm(false, {
        initialContainerImage: 'ignored/override:latest',
        defaultImagePlayServices: {
          image: defaultOrchestratorUiSettings.defaultContainerImage,
          includesGooglePlay: capability
        },
        permissions: {},
        initialUploadedApk: playDependentApk
      })
      expect(screen.getByText(expected)).toBeVisible()
      expect(screen.queryByRole('combobox', { name: 'Android image' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Use recommended image' })).not.toBeInTheDocument()
    }
  )

  it('keeps Google Play compatibility and its updated image visible with customization closed', () => {
    const images = (['none', 'gapps'] as const).map((gmsMode): PlatformImage => ({
      id: gmsMode,
      shortId: gmsMode,
      repoTags: [`local/${gmsMode}:14`],
      repoDigests: [],
      sizeBytes: 1,
      sharedSizeBytes: 0,
      virtualSizeBytes: 1,
      createdAt: '',
      labels: {},
      managed: true,
      containers: 0,
      runtimeMetadataSource: 'stored',
      runtimeMetadata: {
        runtimeKind: 'redroid',
        androidVersion: '14',
        architecture: 'amd64',
        gmsMode,
        signatureSpoofing: 'not_applicable'
      }
    }))
    renderForm(false, {
      images,
      initialContainerImage: 'local/none:14',
      permissions: { 'applications:change-base-image': true },
      initialUploadedApk: playDependentApk
    })
    expect(screen.getByText('Google Play services required')).toBeVisible()
    expect(screen.queryByText('Google Play services included')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Use recommended image' }))

    expect(screen.getByRole('combobox', { name: 'Android image' })).toHaveValue('local/gapps:14')
    expect(screen.getByText('Google Play services included')).toBeVisible()
    expect(screen.getByRole('list', { name: 'Before you create' })).toHaveTextContent(
      'Image includes Google Play services'
    )
    expect(screen.queryByText('Google Play services required')).not.toBeInTheDocument()
  })

  it('explains when a preselected APK is no longer available', () => {
    renderForm(false, { apkSelectionUnavailable: true })
    expect(
      screen.getByText('The selected APK is unavailable. Choose another APK or continue without one.')
    ).toBeVisible()
  })

  it('keeps the selected APK and icon when a dropped replacement fails', async () => {
    const transfer = Promise.withResolvers<void>()
    const inspection = Promise.withResolvers<void>()
    vi.mocked(uploadApkWithFeedback)
      .mockResolvedValueOnce({
        id: 'apk-1',
        ownerUserId: null,
        isShared: false,
        originalName: 'original.apk',
        sha256: '',
        sizeBytes: 10,
        extractedIconDataUrl: 'data:image/png;base64,AA==',
        displayName: 'Original app',
        packageName: null,
        googlePlayServices: { verdict: 'not_detected', evidence: [], analysisVersion: 1 },
        createdAt: '',
        updatedAt: ''
      })
      .mockImplementationOnce(async ({ onError, onProgress }) => {
        onProgress?.(42)
        await transfer.promise
        onProgress?.(100)
        await inspection.promise
        onError?.('Choose a valid APK file.')
        return null
      })
    renderForm()
    const picker = screen.getByLabelText('APK file', { exact: true })
    fireEvent.change(picker, { target: { files: [new File(['apk'], 'original.apk')] } })
    expect(await screen.findByRole('button', { name: 'Use default icon' })).toBeVisible()
    expect(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('Original app')
    expect(screen.getByRole('button', { name: 'Create device' })).toBeEnabled()

    const replacement = new File(['apk'], 'replacement.apk')
    fireEvent.drop(picker, {
      dataTransfer: { types: ['Files'], files: [replacement] }
    })
    const progress = screen.getByRole('progressbar', { name: 'File upload progress' })
    expect(progress).toHaveAttribute('aria-valuenow', '42')
    expect(screen.getByText('Uploading 42%')).toBeVisible()
    expect(topLoader.start).not.toHaveBeenCalled()
    expect(topLoader.setProgress).not.toHaveBeenCalled()
    expect(topLoader.done).not.toHaveBeenCalled()

    await act(async () => {
      transfer.resolve()
      await transfer.promise
    })
    expect(progress).toHaveAttribute('aria-valuenow', '100')
    expect(screen.getByText('Analyzing…')).toBeVisible()
    expect(screen.getByText('replacement.apk')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Create device' })).toBeDisabled()

    await act(async () => {
      inspection.resolve()
      await inspection.promise
    })
    expect(await screen.findByText('Choose a valid APK file.')).toBeVisible()
    expect(screen.queryByRole('progressbar')).toBeNull()
    // The upload row and the summary checklist both keep naming the APK that will be installed.
    expect(screen.getByText('original.apk')).toBeVisible()
    expect(screen.getByRole('list', { name: 'Before you create' })).toHaveTextContent('Installs · original.apk')
    expect(screen.getByRole('button', { name: 'Use default icon' })).toBeVisible()
  })

  it('waits for icon preparation and keeps the current icon on failure', async () => {
    const icon = 'data:image/png;base64,AA=='
    vi.mocked(optimizeIconFile).mockResolvedValueOnce(icon).mockRejectedValueOnce(new Error('Choose another image.'))
    renderForm()
    const picker = screen.getByLabelText('App icon', { exact: true })
    const submit = screen.getByRole('button', { name: 'Create device' })
    const file = new File(['image'], 'icon.png', { type: 'image/png' })

    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Tablet' } })
    expect(submit).toBeEnabled()
    fireEvent.change(picker, { target: { files: [file] } })
    expect(submit).toBeDisabled()
    expect(await screen.findByRole('button', { name: 'Reset icon' })).toBeVisible()
    expect(submit).toBeEnabled()

    fireEvent.change(picker, { target: { files: [file] } })
    expect(await screen.findByText('Choose another image.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Reset icon' })).toBeVisible()
    expect(optimizeIconFile).toHaveBeenCalledTimes(2)
  })

  it('includes pasted IPv4 destinations when Create app is the next action', async () => {
    vi.mocked(submitCreateApplicationAction).mockResolvedValueOnce(
      actionOk({ id: '6d8b5e09-e4bf-4568-9aa9-0572237c04d3' })
    )
    renderForm(true)
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Tablet' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change networking' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Add IPv4 destination' }), {
      target: { value: '192.0.2.10, 10.0.0.0/16' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hide networking' }))
    expect(screen.getByText('Approved destinations only · 2 destinations')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Create device' }))

    await waitFor(() =>
      expect(submitCreateApplicationAction).toHaveBeenCalledWith(
        expect.objectContaining({
          networkPolicyEnabled: true,
          networkPolicyAllowCidrs: ['192.0.2.10/32', '10.0.0.0/16']
        })
      )
    )
  })

  it('names the next step in the summary until the device can be created', () => {
    renderForm()
    const summary = screen.getByRole('complementary', { name: 'New device summary' })
    const next = within(summary).getByRole('status')
    expect(next).toHaveTextContent('Add a name to continue')
    expect(within(summary).getByRole('list', { name: 'Before you create' })).toHaveTextContent('Add a name')

    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Shop' } })

    expect(next).toHaveTextContent('Ready to create')
    expect(summary).toHaveTextContent('Shop')
    expect(summary).toHaveTextContent('No APK')
    expect(screen.getByRole('button', { name: 'Create device' })).toBeEnabled()
  })

  it('requires a name with at least two characters after trimming', () => {
    renderForm()
    const submit = screen.getByRole('button', { name: 'Create device' })
    const name = screen.getByRole('textbox', { name: /Name/ })
    expect(submit).toBeDisabled()
    expect(name).not.toHaveAttribute('aria-invalid')

    for (const value of ['   ', ' A ']) {
      fireEvent.change(name, { target: { value } })
      expect(submit).toBeDisabled()
      expect(name).toHaveAccessibleDescription(/Enter a name with at least 2 characters/)
    }

    fireEvent.change(name, { target: { value: ' AB ' } })
    expect(submit).toBeEnabled()
    expect(name).not.toHaveAttribute('aria-invalid')
    fireEvent.change(name, { target: { value: '' } })
    expect(submit).toBeDisabled()
    expect(name).toHaveAccessibleDescription(/Enter a name with at least 2 characters/)
  })

  it('shows and links to a field error if an invalid draft reaches the submit handler', () => {
    renderForm()
    const name = screen.getByRole<HTMLInputElement>('textbox', { name: /Name/ })
    act(() => name.form?.requestSubmit())
    expect(name).toHaveAccessibleDescription(/Enter a name with at least 2 characters/)
    fireEvent.click(screen.getByRole('button', { name: 'Go to first error' }))
    expect(name).toHaveFocus()
    expect(submitCreateApplicationAction).not.toHaveBeenCalled()
  })

  it('routes the new device through a gateway chosen under Networking', async () => {
    vi.mocked(submitCreateApplicationAction).mockResolvedValueOnce(
      actionOk({ id: '6d8b5e09-e4bf-4568-9aa9-0572237c04d3' })
    )
    const api: EgressRouteApi = {
      listOptions: () => Promise.resolve(actionOk([{ id: 'gw-se', name: 'Sweden VPN', state: 'connected' }])),
      setRoute: vi.fn()
    }
    render(
      <EgressRouteApiProvider value={api}>
        <FeatureFlagsProvider
          manifest={{
            ...appResourcePreviewFeatures,
            features: appResourcePreviewFeatures.features.map(feature =>
              feature.key === 'feature.firewall' ? { ...feature, enabled: true, effective: true } : feature
            )
          }}
        >
          <CreateAppForm
            images={[]}
            initialSettings={defaultOrchestratorUiSettings}
            permissions={{
              'applications:configure-egress': true,
              'applications:use-egress-gateways': true,
              'applications:use-internet': true
            }}
            canBuildImages={false}
          />
        </FeatureFlagsProvider>
      </EgressRouteApiProvider>
    )
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Tablet' } })
    expect(screen.getByText('Approved destinations only · Route: Direct')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Change networking' }))
    expect(screen.getByRole('heading', { name: 'Internet route' })).toBeVisible()
    // The gateway list loads when the form opens; the route then preselects the connected gateway.
    await act(() => Promise.resolve())
    fireEvent.click(screen.getByRole('radio', { name: /Through an egress gateway/ }))
    await waitFor(() => expect(screen.getByText(/Route: Sweden VPN/)).toBeVisible())
    fireEvent.click(screen.getByRole('button', { name: 'Create device' }))

    await waitFor(() =>
      expect(submitCreateApplicationAction).toHaveBeenCalledWith(expect.objectContaining({ egressGatewayId: 'gw-se' }))
    )
  })

  it('rejects invalid destinations before they reach the list', () => {
    renderForm(true)
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Tablet' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change networking' }))
    const destination = screen.getByRole('textbox', { name: 'Add IPv4 destination' })

    fireEvent.change(destination, { target: { value: '192.0.2.999' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(destination).toHaveAccessibleDescription(/is not an IPv4 address or CIDR range/)
    expect(screen.getByText('0 destinations')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Create device' })).toBeEnabled()
  })

  it('keeps the outage visible with a request reference and preserves the draft for retry', async () => {
    vi.mocked(submitCreateApplicationAction).mockResolvedValueOnce(
      actionError({ message: 'The container engine is unavailable.', code: 'upstream_unavailable' }, 'create-123')
    )
    renderForm()
    const name = screen.getByRole('textbox', { name: /Name/ })
    fireEvent.change(name, { target: { value: 'Tablet landscape' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create device' }))

    const notice = await screen.findByRole('alert')
    expect(notice).toHaveTextContent('The container engine is unavailable.')
    expect(within(notice).getByText('Request ID create-123')).toBeVisible()
    expect(name).toHaveValue('Tablet landscape')
    expect(name).not.toHaveAttribute('aria-invalid')
    expect(screen.getByRole('button', { name: 'Create device' })).toBeEnabled()
    expect(push).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })

  it('keeps the name, saved APK, and custom icon for retry after an unusable app ID', async () => {
    const savedApk: UploadedApk = {
      id: 'saved',
      ownerUserId: null,
      isShared: true,
      originalName: 'stockroom.apk',
      displayName: 'Stockroom',
      packageName: 'com.example.stockroom',
      sha256: '',
      sizeBytes: 2048,
      extractedIconDataUrl: 'data:image/png;base64,AA==',
      googlePlayServices: { verdict: 'not_detected', evidence: [], analysisVersion: 1 },
      createdAt: '',
      updatedAt: ''
    }
    const appId = '6d8b5e09-e4bf-4568-9aa9-0572237c04d3'
    const customIcon = 'data:image/png;base64,AQ=='
    vi.mocked(getBff).mockResolvedValueOnce([savedApk]).mockResolvedValueOnce(savedApk)
    vi.mocked(optimizeIconFile).mockResolvedValueOnce(customIcon)
    vi.mocked(submitCreateApplicationAction)
      .mockResolvedValueOnce(actionOk({ id: 'undefined' }, 'create-456'))
      .mockResolvedValueOnce(actionOk({ id: appId }))
    const iconWrite = Promise.withResolvers<string>()
    vi.mocked(sendBff).mockReturnValueOnce(iconWrite.promise)

    renderForm()
    fireEvent.click(screen.getByRole('button', { name: 'Choose from library' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Choose a saved APK' }))
    fireEvent.click(await dialog.findByRole('option', { name: /Stockroom/ }))
    fireEvent.click(dialog.getByRole('button', { name: 'Use APK' }))
    expect(await screen.findByRole('button', { name: 'Use default icon' })).toBeVisible()

    const name = screen.getByRole('textbox', { name: /Name/ })
    expect(name).toHaveValue('Stockroom')
    fireEvent.change(name, { target: { value: 'Tablet landscape' } })
    fireEvent.change(screen.getByLabelText('App icon', { exact: true }), {
      target: { files: [new File(['image'], 'icon.png', { type: 'image/png' })] }
    })
    expect(await screen.findByRole('button', { name: 'Reset icon' })).toBeVisible()
    const submit = screen.getByRole('button', { name: 'Create device' })
    fireEvent.click(submit)

    const notice = await screen.findByRole('alert')
    expect(notice).toHaveTextContent(`Check ${inventoryLabels.managed} before trying again.`)
    expect(notice).toHaveTextContent('Request ID create-456')
    expect(name).toHaveValue('Tablet landscape')
    expect(screen.getByRole('list', { name: 'Before you create' })).toHaveTextContent('stockroom.apk')
    expect(screen.getByRole('button', { name: 'Reset icon' })).toBeVisible()
    expect(sendBff).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()

    fireEvent.click(submit)
    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith(`/machines/android/${appId}`))
    expect(submitCreateApplicationAction).toHaveBeenCalledTimes(2)
    expect(submitCreateApplicationAction).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ name: 'Tablet landscape', uploadedApkId: savedApk.id })
    )
    expect(sendBff).toHaveBeenCalledExactlyOnceWith(`/api/bff/devices/${appId}/icon`, { icon: customIcon }, 'PATCH')
    expect(screen.getByRole('button', { name: 'Opening…' })).toBeDisabled()
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'App icon saved' }))

    iconWrite.resolve(`/api/device-icons/${appId}?v=revision`)
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'App icon saved', variant: 'success' }))
  })

  it('opens the app page only after receiving a valid app ID', async () => {
    const appId = '6d8b5e09-e4bf-4568-9aa9-0572237c04d3'
    vi.mocked(submitCreateApplicationAction).mockResolvedValueOnce(actionOk({ id: appId }))
    renderForm()
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Tablet landscape' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create device' }))

    await waitFor(() => expect(push).toHaveBeenCalledWith(`/machines/android/${appId}`))
    expect(toast).toHaveBeenCalledWith({
      title: 'Creation started',
      description: 'Track provisioning on the app page.',
      variant: 'success'
    })
  })

  it('reveals an error in the collapsed resource section', async () => {
    vi.mocked(submitCreateApplicationAction).mockResolvedValueOnce(
      actionError({
        message: 'Review the highlighted fields and try again.',
        code: 'validation',
        fieldErrors: { memoryLimitMb: ['RAM limit exceeds your quota.'] }
      })
    )
    renderForm()
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Tablet landscape' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create device' }))

    const ram = await screen.findByRole('spinbutton', { name: 'RAM limit' })
    expect(ram).toHaveAccessibleDescription(/RAM limit exceeds your quota/)
    expect(ram).toHaveAccessibleDescription(/Host total 32 GiB/)
    expect(ram).toHaveAttribute('aria-invalid', 'true')
  })

  it('focuses and marks the Name input when the owner already has that app name', async () => {
    const message = 'This owner already has an app with that name. Enter a different name.'
    vi.mocked(submitCreateApplicationAction).mockResolvedValueOnce(
      actionError({ message, code: 'conflict', fieldErrors: { name: [message] } })
    )
    renderForm()
    const name = screen.getByRole('textbox', { name: /Name/ })
    fireEvent.change(name, { target: { value: 'Test app' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create device' }))

    await waitFor(() => expect(name).toHaveFocus())
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(name).toHaveValue('Test app')
    expect(push).not.toHaveBeenCalled()
  })

  it.each([
    ['CPU limit', '16', /Enter a value of 8 or less/, ''],
    ['RAM limit', '32768', /Enter a value of 16384 or less/, ''],
    ['CPU limit', '0.15', /Enter a value in increments of 0\.1/, ''],
    ['Inactivity timeout', '1441', /Enter a value of 1440 or less/, '15'],
    ['Inactivity timeout', '', /Enter a value\./, '0']
  ])('validates %s with value %s when submitted before blur', (label, value, message, corrected) => {
    renderForm()
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Tablet' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change lifecycle and resources' }))
    const input = screen.getByRole<HTMLInputElement>('spinbutton', { name: label })
    const submit = screen.getByRole('button', { name: 'Create device' })
    input.focus()
    fireEvent.change(input, { target: { value } })
    expect(submit).toBeDisabled()

    // Implicit submission with Enter submits the form without blurring the field first.
    act(() => input.form?.requestSubmit())

    expect(submitCreateApplicationAction).not.toHaveBeenCalled()
    expect(screen.getByText('Review the highlighted fields and try again.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Go to first error' }))
    expect(input).toHaveFocus()
    expect(input).toHaveValue(value === '' ? null : Number(value))
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription(message)
    fireEvent.change(input, { target: { value: corrected } })
    expect(submit).toBeEnabled()
  })
})

describe('Create bar in the mobile navigation place', () => {
  const summary = () => screen.getByRole('complementary', { name: 'New device summary' })

  it('takes over only once the form is edited, and Discard starts over from a blank form', () => {
    renderForm()
    expect(summary()).not.toHaveAttribute('data-mobile-chrome-takeover')
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull()

    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), { target: { value: 'Tablet' } })
    expect(summary()).toHaveAttribute('data-mobile-chrome-takeover')

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('')
    expect(summary()).not.toHaveAttribute('data-mobile-chrome-takeover')
  })

  it('treats a preselected APK as an edit that Discard also drops', () => {
    renderForm(false, { initialUploadedApk: playDependentApk })
    expect(summary()).toHaveAttribute('data-mobile-chrome-takeover')

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(summary()).not.toHaveAttribute('data-mobile-chrome-takeover')
    expect(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('')
  })
})

describe('Create app import', () => {
  it('starts from imported values and explains what the file changed', () => {
    renderForm(true, {
      initialValues: {
        ...getInitialCreateAppFormValues(defaultOrchestratorUiSettings),
        name: 'Signal',
        networkPolicyAllowCidrs: ['10.20.0.0/16']
      },
      importNotice: {
        fileName: 'signal.rebroid.yaml',
        applied: ['name', 'network'],
        notApplied: [{ setting: 'spec.runtime.args', value: 'ro.foo=bar', reason: 'args' }],
        missingApk: { fileName: 'Signal-7.21.apk', package: 'org.thoughtcrime.securesms' }
      }
    })

    expect(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('Signal')
    expect(screen.getByText('Approved destinations only · 1 destination')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Change networking' }))
    expect(screen.getByRole('button', { name: 'Remove 10.20.0.0/16' })).toBeVisible()
    const [notice] = screen
      .getAllByRole('status')
      .filter(status => within(status).queryByText('Filled from signal.rebroid.yaml'))
    expect(notice).toHaveTextContent('The file set the name and network access.')
    expect(notice).toHaveTextContent('Review the runtime arguments and network settings before creating the device.')
    expect(notice).toHaveTextContent('spec.runtime.args (ro.foo=bar): Your account cannot change runtime arguments.')
    expect(notice).toHaveTextContent(
      'The file expects Signal-7.21.apk (org.thoughtcrime.securesms), which is not in your APK library.'
    )
  })

  const definitionFile = (name: string) =>
    new File(
      [`apiVersion: rebroid.io/device/v1\nkind: ManagedDevice\nmetadata:\n  name: ${name}\n`],
      'signal.rebroid.yaml'
    )
  const pickDefinition = (file: File) =>
    fireEvent.change(screen.getByLabelText('Device definition file'), { target: { files: [file] } })

  it('fills an untouched form from a file without asking', async () => {
    renderForm(true)
    pickDefinition(definitionFile('Signal'))
    await waitFor(() => expect(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('Signal'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('asks before a file replaces what the user entered', async () => {
    renderForm(true)
    const name = () => screen.getByRole('textbox', { name: /Name/ })
    fireEvent.change(name(), { target: { value: 'Typed' } })

    pickDefinition(definitionFile('Signal'))
    const dialog = await screen.findByRole('dialog', { name: 'Replace what you entered?' })
    expect(dialog).toHaveTextContent('signal.rebroid.yaml')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep my values' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(name()).toHaveValue('Typed')

    pickDefinition(definitionFile('Signal'))
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Replace what you entered?' })).getByRole('button', {
        name: 'Replace'
      })
    )
    await waitFor(() => expect(name()).toHaveValue('Signal'))
  })

  it('selects the file APK with one lookup and names the device after it', async () => {
    const sha256 = 'ab'.repeat(32)
    vi.mocked(getBff).mockReset()
    vi.mocked(getBff).mockResolvedValue({ ...playDependentApk, sha256, originalName: 'Signal-7.21.apk' })
    renderForm(true)
    pickDefinition(
      new File(
        [`apiVersion: rebroid.io/device/v1\nkind: ManagedDevice\nspec:\n  apk:\n    sha256: ${sha256}\n`],
        'signal.rebroid.yaml'
      )
    )
    await waitFor(() => expect(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('Android app'))
    expect(getBff).toHaveBeenCalledExactlyOnceWith(`/api/bff/apks?sha256=${sha256}`)
    expect(screen.getByText(/The file set the APK\./)).toBeVisible()
    expect(screen.queryByText(/APK not found/)).toBeNull()
  })
})

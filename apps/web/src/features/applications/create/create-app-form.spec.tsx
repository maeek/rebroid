import type { ComponentProps, ReactElement } from 'react'
import { fireEvent, render as renderTree, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { submitCreateApplicationAction } from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { appResourcePreviewFeatures } from '../detail/app-resource-preview-data'
import { CreateAppForm } from './create-app-form'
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
})

describe('Create app import', () => {
  const pickDefinition = (file: File) =>
    fireEvent.change(screen.getByLabelText('Device definition file'), { target: { files: [file] } })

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

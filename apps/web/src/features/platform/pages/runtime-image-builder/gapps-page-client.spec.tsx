import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { RuntimeGappsImageBuilderPageClient } from './gapps-page-client'
import { previewPresets } from './gapps-preview-presets'
import type { ContainerImageBuildJob, GappsBuildPresetsResponse } from '@/shared/contracts/platform'

vi.mock('@/lib/http/bff', () => ({
  getBff: vi.fn(),
  sendBff: vi.fn()
}))
vi.mock('@/shared/model/settings/use-orchestrator-ui-settings', () => ({
  saveOrchestratorUiSettings: vi.fn()
}))

const presetResponse: GappsBuildPresetsResponse = {
  presets: previewPresets,
  resources: {
    canBuild: true,
    diskAvailableBytes: 20 * 1024 ** 3,
    memoryAvailableBytes: 4 * 1024 ** 3,
    cpuCount: 2,
    diskRequirementMet: true,
    memoryRequirementMet: true,
    cpuRecommendationMet: true,
    messages: ['Ready to build.']
  }
}

describe('RuntimeGappsImageBuilderPageClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('presents one primary build action without custom-builder controls', () => {
    render(
      <RuntimeGappsImageBuilderPageClient
        presetResponse={presetResponse}
        initialJob={null}
      />
    )

    expect(screen.getAllByRole('button', { name: 'Build image' })).toHaveLength(1)
    expect(screen.queryByText('Dockerfile')).toBeNull()
    expect(screen.queryByText('Context')).toBeNull()
    expect(screen.getByRole('link', { name: 'Custom builder' })).toBeTruthy()
  })

  it('uses the displayed fallback preset for cache and build requests', async () => {
    const fallback = presetResponse.presets.find(preset => preset.androidVersion === '16')!
    vi.mocked(sendBff)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        id: 'fallback-job',
        status: 'queued',
        targetImage: fallback.defaultTargetImage,
        logTail: ''
      } satisfies Partial<ContainerImageBuildJob>)
    render(
      <RuntimeGappsImageBuilderPageClient
        presetResponse={{ ...presetResponse, presets: [fallback] }}
        initialJob={null}
      />
    )
    expect(screen.getByRole('textbox', { name: 'Target image' })).toHaveValue(fallback.defaultTargetImage)
    fireEvent.click(screen.getByRole('button', { name: /^Package cache/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear cache' }))
    await waitFor(() =>
      expect(sendBff).toHaveBeenCalledWith(
        '/api/bff/platform/image-builds/gapps/cache',
        { androidVersion: '16' },
        'DELETE'
      )
    )
    fireEvent.click(screen.getByRole('button', { name: 'Build image' }))
    await waitFor(() =>
      expect(sendBff).toHaveBeenCalledWith('/api/bff/platform/image-builds/gapps', {
        androidVersion: '16',
        targetImage: fallback.defaultTargetImage
      })
    )
  })

  it('requires a writable target tag before queueing a build', () => {
    render(
      <RuntimeGappsImageBuilderPageClient
        presetResponse={presetResponse}
        initialJob={null}
      />
    )
    const target = screen.getByRole('textbox', { name: 'Target image' })
    fireEvent.change(target, { target: { value: 'local/image@sha256:' + 'a'.repeat(64) } })
    const build = screen.getByRole('button', { name: 'Build image' })
    expect(build).toBeDisabled()
    expect(screen.getByText('Target image must use a writable tag.')).toBeVisible()
    fireEvent.click(build)
    expect(sendBff).not.toHaveBeenCalled()
    fireEvent.change(target, { target: { value: 'local/image:ready' } })
    expect(build).toBeEnabled()
  })

  it('uses the job snapshot for unfamiliar phases and marks its own cache step', () => {
    const activeJob = {
      id: 'snapshot',
      buildKind: 'redroid_gapps_patch',
      status: 'running',
      cacheState: 'hit',
      phase: 'reviewing',
      targetImage: 'local/test:16',
      workflow: {
        ...previewPresets[0].workflow,
        steps: [
          { id: 'queued', label: 'Queued' },
          { id: 'fetching', label: 'Get files', cacheable: true },
          { id: 'reviewing', label: 'Review components' },
          { id: 'complete', label: 'Complete' }
        ]
      },
      logTail: '[Rebroid step: fetching]\nCache hit\n[Rebroid step: reviewing]\nProcessing'
    } as ContainerImageBuildJob
    render(
      <RuntimeGappsImageBuilderPageClient
        presetResponse={presetResponse}
        initialJob={activeJob}
      />
    )
    expect(screen.getByText('Step 3 of 4')).toBeVisible()
    expect(screen.getByRole('button', { name: /Get files Cached/ })).toBeVisible()
    expect(screen.getByTestId('active-build-phase')).toHaveTextContent('Review components')
    expect(screen.queryByText('Pull ReDroid base')).toBeNull()
    expect(screen.getByLabelText('Build logs', { selector: 'pre' })).toHaveTextContent('Processing')
  })

  it('shows progress with a combined legacy log that follows the latest output', () => {
    const scrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight')
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 480 })
    const activeJob = {
      id: 'job-1',
      buildKind: 'redroid_gapps_patch',
      status: 'running',
      phase: 'building_gapps',
      targetImage: 'local/redroid-gapps:14',
      logTail: 'Building package'
    } as ContainerImageBuildJob

    try {
      render(
        <RuntimeGappsImageBuilderPageClient
          presetResponse={presetResponse}
          initialJob={activeJob}
        />
      )

      const log = screen.getByLabelText('Build logs', { selector: 'pre' })
      expect(screen.getByRole('heading', { name: 'Build status' })).toBeTruthy()
      expect(screen.getByRole('complementary')).toBeTruthy()
      expect(screen.getByRole('switch', { name: 'Follow latest output' })).toBeChecked()
      expect(screen.getByText(/Step 4 of 8/)).toBeTruthy()
      const activePhase = screen.getByTestId('active-build-phase')
      expect(activePhase).toHaveAttribute('aria-current', 'step')
      expect(screen.getByTestId('active-phase-spinner')).toHaveClass('motion-safe:animate-spin')
      expect(screen.queryByRole('progressbar')).toBeNull()
      expect(log).toHaveClass('max-w-full', 'min-w-0', 'overflow-auto', 'whitespace-pre-wrap')
      expect(log.textContent).toContain('Building package')
      expect(log.scrollTop).toBe(480)
    } finally {
      if (scrollHeight) {
        Object.defineProperty(HTMLElement.prototype, 'scrollHeight', scrollHeight)
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight')
      }
    }
  })

  it('opens the current step, lets readers inspect earlier output and keeps pending steps closed', () => {
    const job = {
      id: 'job-phases',
      status: 'running',
      phase: 'building_gapps',
      targetImage: 'local/redroid-gapps:16',
      logTail: '[Rebroid step: pulling_base]\nPulled base\n[Rebroid step: building_gapps]\nSigning package'
    } as ContainerImageBuildJob
    render(
      <RuntimeGappsImageBuilderPageClient
        presetResponse={presetResponse}
        initialJob={job}
      />
    )
    const current = screen.getByRole('button', { name: /Build MindTheGapps package/ })
    expect(current).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Signing package')).toBeVisible()
    expect(screen.queryByText('Pulled base')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Pull ReDroid base/ }))
    expect(current).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('Pulled base')).toBeVisible()
    expect(screen.queryByText('Signing package')).toBeNull()
    expect(screen.getByRole('button', { name: /Patch image/ })).toBeDisabled()
    fireEvent.click(current)
    fireEvent.click(current)
    expect(screen.queryByLabelText('Build logs')).toBeNull()
  })

  it.each(['14', '15', '16'])('starts an Android %s build through the BFF', async androidVersion => {
    const targetImage = `local/redroid-gapps:${androidVersion}`
    const queuedJob = {
      id: 'job-2',
      buildKind: 'redroid_gapps_patch',
      status: 'queued',
      phase: 'queued',
      targetImage,
      logTail: ''
    } as ContainerImageBuildJob
    vi.mocked(sendBff).mockResolvedValue(queuedJob)

    render(
      <RuntimeGappsImageBuilderPageClient
        presetResponse={presetResponse}
        initialJob={null}
      />
    )

    if (androidVersion !== '16') {
      fireEvent.click(screen.getByRole('combobox', { name: 'Android version' }))
      const option = await screen.findByRole('option', { name: `Android ${androidVersion}` })
      fireEvent.pointerDown(option, { pointerType: 'mouse' })
      fireEvent.click(option)
    }
    if (androidVersion === '16') {
      expect(screen.getByRole('link', { name: /Android-Generic/ })).toHaveAttribute(
        'href',
        previewPresets[0].sourceLink
      )
      expect(screen.getByText(/Play services 25.08.34/)).toBeVisible()
    } else {
      expect(screen.getByRole('link', { name: /MindTheGapps/ })).toBeVisible()
      expect(screen.queryByText(/Play services 25.08.34/)).toBeNull()
    }
    expect(screen.getByRole('textbox', { name: 'Target image' })).toHaveValue(targetImage)
    fireEvent.click(screen.getByRole('button', { name: 'Build image' }))

    await waitFor(() => {
      expect(sendBff).toHaveBeenCalledWith('/api/bff/platform/image-builds/gapps', {
        androidVersion,
        targetImage
      })
    })
    expect(screen.getByRole('button', { name: 'Cancel build' })).toBeEnabled()
  })

  it('shows cancellation progress while the request is pending', async () => {
    const activeJob = {
      id: 'job-3',
      buildKind: 'redroid_gapps_patch',
      status: 'running',
      phase: 'building_image',
      targetImage: 'local/redroid-gapps:14',
      logTail: 'Patching image'
    } as ContainerImageBuildJob
    vi.mocked(sendBff).mockImplementation(() => new Promise(() => undefined))

    render(
      <RuntimeGappsImageBuilderPageClient
        presetResponse={presetResponse}
        initialJob={activeJob}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cancel build' }))

    expect(await screen.findByRole('button', { name: 'Cancelling…' })).toHaveAttribute('aria-busy', 'true')
  })
})

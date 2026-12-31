import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
})

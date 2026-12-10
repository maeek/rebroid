import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { getProvisioningSteps } from './provisioning-steps'
import { ProvisioningStepsList } from './provisioning-steps-list'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

const provisioningApp = (lifecycleStage: AppDefinition['lifecycleStage'], detailTitle: string) =>
  ({
    status: 'provisioning',
    lifecycleStage,
    apkOriginalName: 'shop.apk',
    uploadedApkId: null,
    statusMessage: null,
    imagePullProgress: null,
    statusDetail: { code: lifecycleStage, title: detailTitle, description: null, tone: 'info' }
  }) as unknown as AppDefinition

const renderSteps = (app: AppDefinition) => (
  <ProvisioningStepsList
    app={app}
    steps={getProvisioningSteps(app) ?? []}
  />
)

describe('provisioning steps list', () => {
  it('shows only the current step, its position and the step after it', () => {
    render(renderSteps(provisioningApp('android_booting', 'Booting Android')))

    expect(screen.getByText('Step 4 of 5')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Booting Android' })).toBeInTheDocument()
    expect(screen.getByText('Next · Install the APK')).toBeInTheDocument()
    const progress = screen.getByRole('list', { name: 'Setup progress' })
    expect(within(progress).getAllByRole('listitem')).toHaveLength(5)
    const current = within(progress)
      .getAllByRole('listitem')
      .filter(item => item.getAttribute('aria-current') === 'step')
    expect(current.map(item => item.textContent)).toEqual(['Boot Android (in progress)'])
  })

  it('names a sub-stage that differs from the step and moves on when the stage changes', () => {
    const { rerender } = render(renderSteps(provisioningApp('network_creating', 'Creating network')))

    expect(screen.getByRole('heading', { name: 'Creating storage and network' })).toBeInTheDocument()
    expect(screen.getByText('Creating network')).toBeInTheDocument()

    rerender(renderSteps(provisioningApp('apk_installing', 'Installing APK')))

    expect(screen.getByText('Step 5 of 5')).toBeInTheDocument()
    expect(screen.getAllByRole('heading').map(heading => heading.textContent)).toContain('Installing the APK')
    expect(screen.queryByText(/^Next ·/)).not.toBeInTheDocument()
  })
})

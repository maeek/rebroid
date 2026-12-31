import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { AppManageTechnicalDetails } from './app-manage-technical-details'

const app = {
  ...previewApp,
  containerId: 'container-id',
  containerName: 'worker',
  containerImage: 'registry/runtime:latest',
  networkName: 'worker-network'
}

describe('app diagnostic resource references', () => {
  it('links infrastructure resources only when administrator access is provided', () => {
    render(
      <AppManageTechnicalDetails
        app={app}
        canViewInfrastructure
      />
    )
    expect(screen.getByRole('link', { name: 'worker-network' })).toHaveAttribute(
      'href',
      '/admin/docker/networks/local/worker-network'
    )
    expect(screen.getByRole('link', { name: 'registry/runtime:latest' })).toHaveAttribute(
      'href',
      '/admin/docker/images/local/registry%2Fruntime%3Alatest'
    )
    expect(screen.getByRole('link', { name: 'worker' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/container-id'
    )
    expect(screen.getByRole('button', { name: 'Copy Network' })).toBeInTheDocument()
  })
})

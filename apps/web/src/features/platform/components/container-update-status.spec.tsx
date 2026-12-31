import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ContainerUpdateCell, ContainerUpdatesContext } from './container-update-status'
import { imagePullKey, type ImagePullPhase } from './use-runtime-image-pull'
import type { ContainerUpdatePhase } from '../hooks/use-container-updates'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

const web = {
  hostId: 'local',
  id: 'c1',
  shortId: 'c1',
  names: ['web'],
  state: 'running',
  managed: false,
  orphaned: false,
  applicationId: null,
  labels: {},
  update: 'available',
  updateReference: 'nginx:latest'
} as unknown as OnDockerHost<PlatformContainer>

const show = (container: Partial<PlatformContainer>, phase?: ContainerUpdatePhase, pullPhase?: ImagePullPhase) => {
  const onUpdate = vi.fn()
  const onPull = vi.fn()
  render(
    <ContainerUpdatesContext
      value={{
        phases: new Map(phase ? [['local/c1', phase]] : []),
        busy: false,
        onUpdate,
        pullPhases: new Map(pullPhase ? [[imagePullKey('local', 'nginx:latest'), pullPhase]] : []),
        onPull
      }}
    >
      <ContainerUpdateCell container={{ ...web, ...container }} />
    </ContainerUpdatesContext>
  )
  return { onUpdate, onPull }
}

it('only says so where Rebroid does not update the container itself', () => {
  show({ applicationId: 'app-1', updateReference: null })
  expect(screen.getByText('Update available')).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()
})

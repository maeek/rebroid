import { fireEvent, render, screen } from '@testing-library/react'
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

it('asks to update a container that has something newer', () => {
  const { onUpdate, onPull } = show({})
  fireEvent.click(screen.getByRole('button', { name: 'Update available. Update web' }))
  expect(onUpdate).toHaveBeenCalledExactlyOnceWith(web)
  expect(onPull).not.toHaveBeenCalled()
})

it('only says so where Rebroid does not update the container itself', () => {
  show({ applicationId: 'app-1', updateReference: null })
  expect(screen.getByText('Update available')).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()
})

it.each([
  [null, 'Not checked'],
  ['current', 'Up to date'],
  ['failed', 'Could not check']
] as const)('pulls the image of a container in the state %s, and leaves the container alone', (update, state) => {
  const { onUpdate, onPull } = show({ update })
  fireEvent.click(screen.getByRole('button', { name: `${state}. Pull nginx:latest again` }))
  expect(onPull).toHaveBeenCalledExactlyOnceWith('local', 'nginx:latest')
  expect(onUpdate).not.toHaveBeenCalled()
})

it('says that no registry has the image of a container', () => {
  show({ update: 'local', updateReference: null })
  expect(screen.getByText('Local only')).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()
})

it('shows how far a pull of the image is, also when an update is known', () => {
  show({}, undefined, 'transferring-layers')
  expect(screen.getByText('Downloading…')).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()
})

it('shows a dash for a container whose image cannot be asked about', () => {
  show({ update: null, updateReference: null })
  expect(screen.getByLabelText('Not checked')).toHaveTextContent('--')
})

it('shows how far a running update is', () => {
  show({}, 'pulling')
  expect(screen.getByText('Downloading…')).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()
})

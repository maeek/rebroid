import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ContainerUpdateCell, ContainerUpdatesContext } from './container-update-status'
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
  update: 'available'
} as unknown as OnDockerHost<PlatformContainer>

const show = (container: Partial<PlatformContainer>, phase?: ContainerUpdatePhase) => {
  const onUpdate = vi.fn()
  render(
    <ContainerUpdatesContext value={{ phases: new Map(phase ? [['local/c1', phase]] : []), busy: false, onUpdate }}>
      <ContainerUpdateCell container={{ ...web, ...container }} />
    </ContainerUpdatesContext>
  )
  return onUpdate
}

it('asks to update a container that has something newer', () => {
  const onUpdate = show({})
  fireEvent.click(screen.getByRole('button', { name: 'Update available. Update web' }))
  expect(onUpdate).toHaveBeenCalledExactlyOnceWith(web)
})

it('only says so where Rebroid does not update the container itself', () => {
  show({ applicationId: 'app-1' })
  expect(screen.getByText('Update available')).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()
})

it('shows a dash until somebody checks', () => {
  show({ update: null })
  expect(screen.getByLabelText('Not checked')).toHaveTextContent('--')
})

it('shows how far a running update is', () => {
  show({}, 'pulling')
  expect(screen.getByText('Downloading…')).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()
})

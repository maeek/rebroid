import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { RuntimeImagePullList } from './runtime-image-pull-list'
import { unconfirmedImagePull } from './runtime-image-pull-notice'
import type { FollowedImagePull } from './use-runtime-image-pull'

vi.mock('@/server/orchestrator/platform/image-actions', () => ({ pullPlatformImageAction: vi.fn() }))

const local = { id: 'local', name: 'This host' }
const attic = { id: '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01', name: 'Attic' }

const pull = (image: string, overrides: Partial<FollowedImagePull> = {}): FollowedImagePull => ({
  key: image,
  hostId: 'local',
  registry: 'docker-hub',
  image,
  phase: 'transferring-layers',
  job: { id: 'job', replacesId: 'sha256:old' },
  stale: false,
  failure: null,
  oldContainers: 0,
  ...overrides
})

const show = (pulls: FollowedImagePull[], hosts = [local]) => {
  const actions = { pull: vi.fn(), dismiss: vi.fn() }
  render(
    <RuntimeImagePullList
      pulls={{ pulls, ...actions }}
      hosts={hosts}
    />
  )
  return actions
}

it('takes no room without a pull', () => {
  show([])
  expect(screen.queryByRole('list')).toBeNull()
})

it('shows one line for each pull, with its host when there are several', () => {
  show([pull('nginx'), pull('redis:8', { hostId: attic.id, stale: true })], [local, attic])
  const lines = within(screen.getByRole('list', { name: 'Image pulls' })).getAllByRole('listitem')
  expect(lines).toHaveLength(2)
  expect(lines[0]).toHaveTextContent('nginx · This hostDownloading and extracting layers…')
  expect(lines[1]).toHaveTextContent('redis:8 · AtticProgress could not be refreshed. Retrying…')
  expect(screen.queryByRole('button')).toBeNull()
})

it('says why a pull failed and tries it again', () => {
  const failed = pull('nginx', {
    phase: 'failed',
    failure: { message: 'The registry said no.', code: 'upstream_error', requestId: 'r-1' }
  })
  const actions = show([failed])
  expect(screen.getByRole('alert')).toHaveTextContent('nginxCould not pull image. The registry said no. Request ID r-1')
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(actions.pull).toHaveBeenCalledWith(failed)
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss nginx' }))
  expect(actions.dismiss).toHaveBeenCalledWith('nginx')
})

it('does not offer to repeat a pull that may still run', () => {
  show([pull('nginx', { phase: 'failed', failure: unconfirmedImagePull })])
  expect(screen.getByRole('alert')).toHaveTextContent('Image pull could not be confirmed.')
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
})

it('leads to the containers that stay on the old image', () => {
  show([pull('nginx', { hostId: attic.id, phase: 'pulled', oldContainers: 2 })], [local, attic])
  expect(screen.getByRole('status')).toHaveTextContent('2 containers still run the old image.')
  expect(screen.getByRole('link', { name: 'Show containers' })).toHaveAttribute(
    'href',
    `/admin/docker/containers?image=sha256%3Aold&host=${attic.id}`
  )
})

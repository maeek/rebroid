import { render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { RuntimeImagePullList } from './runtime-image-pull-list'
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
  ...overrides
})

const show = (pulls: FollowedImagePull[], hosts = [local]) =>
  render(
    <RuntimeImagePullList
      pulls={pulls}
      hosts={hosts}
    />
  )

it('takes no room without a pull', () => {
  show([])
  expect(screen.queryByRole('list')).toBeNull()
})

it('shows one line for each pull, with its host when there are several', () => {
  show([pull('nginx'), pull('redis:8', { hostId: attic.id, stale: true })], [local, attic])
  const lines = within(screen.getByRole('list', { name: 'Image pulls' })).getAllByRole('listitem')
  expect(lines).toHaveLength(2)
  expect(lines[0]).toHaveTextContent('nginxThis hostDownloading and extracting layers…')
  expect(lines[1]).toHaveTextContent('redis:8AtticProgress could not be refreshed. Retrying…')
  expect(screen.queryByRole('button')).toBeNull()
})

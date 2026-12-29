import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ImagePullsContext, ImageUpdateCell, ImageUpdateStatus } from './image-update-status'
import { imagePullKey } from './use-runtime-image-pull'
import type { OnDockerHost, PlatformInventoryImage } from '@/shared/contracts/platform'

vi.mock('@/server/orchestrator/platform/image-actions', () => ({ pullPlatformImageAction: vi.fn() }))

const nginx = { update: 'available', updateReference: 'nginx:latest', updateCheckedAt: null } as const

describe('ImageUpdateStatus', () => {
  it.each([
    ['available', 'Update available'],
    ['current', 'Up to date'],
    ['failed', 'Could not check'],
    [null, 'Not checked']
  ] as const)('pulls the image again from the state %s', (update, state) => {
    const onPull = vi.fn()
    render(
      <ImageUpdateStatus
        image={{ ...nginx, update }}
        onPull={onPull}
      />
    )
    const button = screen.getByRole('button', { name: `${state}. Pull nginx:latest again` })
    expect(button).toHaveAttribute('data-state', update ?? 'unchecked')
    fireEvent.click(button)
    expect(onPull).toHaveBeenCalledExactlyOnceWith('nginx:latest')
  })

  it('has nothing to pull for an image that is only here, or has no name', () => {
    const { rerender } = render(<ImageUpdateStatus image={{ ...nginx, update: 'local', updateReference: null }} />)
    expect(screen.getByText('Local only')).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()

    rerender(<ImageUpdateStatus image={{ ...nginx, update: null, updateReference: null }} />)
    expect(screen.getByLabelText('The image has no name to pull')).toBeVisible()
    expect(screen.queryByText('Not checked')).toBeNull()
  })
})

it('shows the running pull of any name of the image in its row', () => {
  const image = {
    ...nginx,
    hostId: 'local',
    repoTags: ['nginx:1.29', 'nginx:latest']
  } as unknown as OnDockerHost<PlatformInventoryImage>
  const row = (key: string) => (
    <ImagePullsContext value={{ phases: new Map([[key, 'transferring-layers']]), onPull: vi.fn() }}>
      <ImageUpdateCell image={image} />
    </ImagePullsContext>
  )
  const { rerender } = render(row(imagePullKey('local', 'docker.io/library/nginx')))
  expect(screen.getByText('Downloading…')).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()

  rerender(row(imagePullKey('other', 'nginx')))
  expect(screen.getByRole('button', { name: /^Update available/ })).toBeEnabled()
})

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RuntimeImagePullDialog } from './runtime-image-pull-form'
import type { RuntimeImagePulls } from './use-runtime-image-pull'
import type { DockerHostsRead } from '@/shared/contracts/platform'

vi.mock('@/server/orchestrator/platform/image-actions', () => ({ pullPlatformImageAction: vi.fn() }))

const local = { id: 'local', name: 'This host' }
const attic = { id: '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01', name: 'Attic' }
const lab = { id: '7d2c1a90-5b3e-4f6a-8c21-9e0f4b6d3a72', name: 'Lab' }
const oneHost: DockerHostsRead = { hosts: [local], unavailableHosts: [] }

const setup = (grid = oneHost) => {
  const onPull = vi.fn<RuntimeImagePulls['request']>()
  const onOpenChange = vi.fn()
  const dialog = (shown: DockerHostsRead) => (
    <RuntimeImagePullDialog
      open
      grid={shown}
      onOpenChange={onOpenChange}
      onPull={onPull}
    />
  )
  const { rerender } = render(dialog(grid))
  return { onPull, onOpenChange, show: (shown: DockerHostsRead) => rerender(dialog(shown)) }
}
const imageField = () => screen.getByRole('textbox', { name: /Image/ })
const submit = () =>
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Pull image' })).getByRole('button', { name: 'Pull image' })
  )

describe('RuntimeImagePullDialog', () => {
  it('stays open with the draft while the pull is refused and closes once it began', async () => {
    const { onPull, onOpenChange } = setup()
    onPull
      .mockResolvedValueOnce({ message: 'The registry rejected the pull.', code: 'upstream_error', requestId: '' })
      .mockResolvedValueOnce(null)
    expect(screen.getByRole('button', { name: 'Pull image' })).toBeDisabled()

    fireEvent.change(imageField(), { target: { value: ' nginx ' } })
    submit()
    expect(await screen.findByRole('alert')).toHaveTextContent('The registry rejected the pull.')
    expect(imageField()).toHaveValue(' nginx ')
    expect(onOpenChange).not.toHaveBeenCalled()

    submit()
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false))
    expect(onPull).toHaveBeenLastCalledWith({ registry: 'docker-hub', image: 'nginx', hostId: 'local' })
  })

  it('shows what is wrong with the name at its field', async () => {
    const { onPull } = setup()
    const message = 'Enter a Docker Hub image such as nginx:latest or grafana/grafana:latest.'
    onPull.mockResolvedValue({ message, code: 'validation', requestId: '', fieldErrors: { image: [message] } })
    fireEvent.change(imageField(), { target: { value: 'ghcr.io/a/b' } })
    submit()
    await waitFor(() => expect(imageField()).toHaveAccessibleDescription(message))
    expect(imageField()).toBeInvalid()
  })

  it('asks for no host while only one answers', () => {
    const { show } = setup()
    expect(screen.queryByRole('combobox', { name: 'Agent' })).toBeNull()
    show({ hosts: [local, lab], unavailableHosts: [{ ...lab, reason: null }] })
    expect(screen.queryByRole('combobox', { name: 'Agent' })).toBeNull()
  })

  it('pulls on the chosen host, which stays chosen after it goes away', async () => {
    const { onPull, show } = setup({ hosts: [local, attic, lab], unavailableHosts: [{ ...lab, reason: null }] })
    onPull.mockResolvedValue(null)
    const host = screen.getByRole('combobox', { name: 'Agent' })
    expect(host).toHaveTextContent('This host')
    fireEvent.click(host)
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['This host', 'Attic'])
    const option = screen.getByRole('option', { name: 'Attic' })
    fireEvent.pointerDown(option, { pointerType: 'mouse' })
    fireEvent.click(option)

    show({ hosts: [local, attic], unavailableHosts: [{ ...attic, reason: null }] })
    expect(screen.getByRole('combobox', { name: 'Agent' })).toHaveTextContent('Attic')
    fireEvent.change(imageField(), { target: { value: 'nginx' } })
    submit()
    await waitFor(() => expect(onPull).toHaveBeenCalledWith(expect.objectContaining({ hostId: attic.id })))
  })
})

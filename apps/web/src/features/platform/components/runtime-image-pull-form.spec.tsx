import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { pullPlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { RuntimeImagePullForm } from './runtime-image-pull-form'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

vi.mock('@/server/orchestrator/platform/image-actions', () => ({
  pullPlatformImageAction: vi.fn()
}))

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const local = { id: 'local', name: 'This host' }
const attic = { id: '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01', name: 'Attic' }
const lab = { id: '7d2c1a90-5b3e-4f6a-8c21-9e0f4b6d3a72', name: 'Lab' }
const away = { ...lab, reason: null }

describe('RuntimeImagePullForm', () => {
  it('keeps the draft on failure and refreshes the inventory after a confirmed retry', async () => {
    const onPulled = vi.fn()
    const pull = Promise.withResolvers<Awaited<ReturnType<typeof pullPlatformImageAction>>>()
    vi.mocked(pullPlatformImageAction)
      .mockReturnValueOnce(pull.promise)
      .mockResolvedValueOnce(actionOk({ id: 'job', image: 'docker.io/alpine:3', hostId: 'local', phase: 'queued' }))
    const progress = Promise.withResolvers<{ id: string; image: string; phase: string }>()
    vi.mocked(getBff)
      .mockReturnValueOnce(progress.promise)
      .mockResolvedValueOnce({ id: 'job', image: 'docker.io/alpine:3', phase: 'pulled' })
    render(<RuntimeImagePullForm onPulled={onPulled} />)

    const image = screen.getByRole('textbox', { name: /Image/ })
    const submit = screen.getByRole('button', { name: 'Pull image' })
    expect(submit).toBeDisabled()
    fireEvent.change(image, { target: { value: 'alpine:3' } })
    fireEvent.click(submit)

    expect(screen.getByRole('button', { name: 'Submitting pull request…' })).toBeDisabled()
    expect(image).toBeDisabled()
    expect(pullPlatformImageAction).toHaveBeenCalledWith('docker-hub', 'alpine:3', 'local')
    expect(onPulled).not.toHaveBeenCalled()

    pull.resolve(actionError({ message: 'The registry rejected the pull.', requestId: 'pull-request' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Request ID pull-request')
    expect(image).toHaveValue('alpine:3')
    expect(onPulled).not.toHaveBeenCalled()

    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    expect(await screen.findByRole('button', { name: 'Waiting for Docker…' })).toBeDisabled()
    expect(onPulled).not.toHaveBeenCalled()
    progress.resolve({ id: 'job', image: 'docker.io/alpine:3', phase: 'transferring-layers' })
    expect(await screen.findByRole('button', { name: 'Downloading and extracting layers…' })).toBeDisabled()
    await waitFor(() => expect(onPulled).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect(image).toHaveValue('')
  })

  it('asks for no host while only one is connected', () => {
    const { rerender } = render(<RuntimeImagePullForm grid={{ hosts: [local], unavailableHosts: [] }} />)
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    expect(screen.queryByRole('combobox', { name: 'Host' })).toBeNull()

    rerender(<RuntimeImagePullForm grid={{ hosts: [local, lab], unavailableHosts: [away] }} />)
    expect(screen.queryByRole('combobox', { name: 'Host' })).toBeNull()
  })

  it('pulls on the chosen host, which stays chosen after it goes away', async () => {
    vi.mocked(pullPlatformImageAction).mockResolvedValue(actionError({ message: 'The host is away.' }))
    const { rerender } = render(
      <RuntimeImagePullForm grid={{ hosts: [local, attic, lab], unavailableHosts: [away] }} />
    )
    const host = screen.getByRole('combobox', { name: 'Host' })
    expect(host).toHaveTextContent('This host')
    fireEvent.click(host)
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['This host', 'Attic'])
    const option = screen.getByRole('option', { name: 'Attic' })
    fireEvent.pointerDown(option, { pointerType: 'mouse' })
    fireEvent.click(option)
    expect(host).toHaveTextContent('Attic')

    rerender(<RuntimeImagePullForm grid={{ hosts: [local, attic], unavailableHosts: [{ ...attic, reason: null }] }} />)
    expect(screen.getByRole('combobox', { name: 'Host' })).toHaveTextContent('Attic')
    fireEvent.change(screen.getByRole('textbox', { name: /Image/ }), { target: { value: 'alpine:3' } })
    fireEvent.submit(screen.getByRole('form', { name: 'Pull image' }))
    await waitFor(() =>
      expect(pullPlatformImageAction).toHaveBeenCalledExactlyOnceWith('docker-hub', 'alpine:3', attic.id)
    )
  })
})

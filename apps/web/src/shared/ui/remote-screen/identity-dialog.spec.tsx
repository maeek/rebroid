import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { IdentityDialog, type RemoteIdentity } from './identity-dialog'

const pinned = `SHA256:${'a'.repeat(43)}`
const first = `SHA256:${'b'.repeat(43)}`
const second = `SHA256:${'c'.repeat(43)}`
const onTrust = vi.fn<(fingerprint: string) => Promise<void>>()

const dialog = (open: boolean, identity: RemoteIdentity | null) => (
  <IdentityDialog
    open={open}
    onOpenChange={() => undefined}
    title='Changed'
    description='Another one answered.'
    identity={identity}
    onTrust={onTrust}
  />
)
const trust = () => fireEvent.click(screen.getByRole('button', { name: 'Trust and connect' }))

it('trusts the fingerprint it showed when it opened, and not one that is read meanwhile', async () => {
  onTrust.mockRejectedValueOnce(new Error('No'))
  const { rerender } = render(dialog(true, { pinned, offered: first }))
  rerender(dialog(true, { pinned, offered: second }))
  expect(screen.getByText(first)).toBeInTheDocument()
  expect(screen.queryByText(second)).not.toBeInTheDocument()
  trust()
  await waitFor(() => expect(onTrust).toHaveBeenLastCalledWith(first))
  expect(await screen.findByRole('alert')).toBeInTheDocument()

  // Another opening is another question.
  rerender(dialog(false, null))
  rerender(dialog(true, { pinned, offered: second }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  trust()
  await waitFor(() => expect(onTrust).toHaveBeenLastCalledWith(second))
})

it('goes on to the next offer once the one it shows was answered', async () => {
  onTrust.mockResolvedValue(undefined)
  const { rerender } = render(dialog(true, { pinned, offered: first }))
  trust()
  await waitFor(() => expect(onTrust).toHaveBeenLastCalledWith(first))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Trust and connect' })).toBeEnabled())
  // The first one was too old, so the caller asks about what the computer offers now.
  rerender(dialog(true, { pinned, offered: second }))
  expect(screen.getByText(second)).toBeInTheDocument()
})

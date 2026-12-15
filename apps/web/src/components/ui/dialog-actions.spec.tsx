import type { ReactNode } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'

const renderInDialog = (ui: ReactNode, onOpenChange = vi.fn()) =>
  render(
    <Dialog
      open
      onOpenChange={onOpenChange}
    >
      <DialogContent showCloseButton={false}>
        <DialogTitle>Dialog title</DialogTitle>
        {ui}
      </DialogContent>
    </Dialog>
  )

describe('DialogActions', () => {
  it('closes through DialogClose and submits the form by default', () => {
    const onOpenChange = vi.fn()
    renderInDialog(
      <DialogActions
        pending={false}
        submitLabel='Save'
      />,
      onOpenChange
    )

    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('type', 'submit')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onOpenChange).toHaveBeenCalledWith(false, expect.any(Object))
  })

  it('disables both actions while pending and shows the pending label', () => {
    renderInDialog(
      <DialogActions
        onCancel={vi.fn()}
        pending
        pendingLabel='Saving…'
        submitLabel='Save'
      />
    )

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  })

  it('calls the handlers, renders the leading slot and keeps a plain submit without a pending state', () => {
    const onCancel = vi.fn()
    const onSubmit = vi.fn()
    renderInDialog(
      <DialogActions
        leading={<span>Leading</span>}
        cancelLabel='Not now'
        onCancel={onCancel}
        onSubmit={onSubmit}
        submitLabel='Apply'
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    const submit = screen.getByRole('button', { name: 'Apply' })
    fireEvent.click(submit)
    expect(onCancel).toHaveBeenCalledOnce()
    expect(onSubmit).toHaveBeenCalledOnce()
    expect(submit).toHaveAttribute('type', 'button')
    expect(submit).not.toHaveAttribute('aria-busy')
    expect(screen.getByText('Leading')).toBeInTheDocument()
  })

  it('omits the submit action without a label', () => {
    renderInDialog(<DialogActions cancelDisabled />)

    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  })
})

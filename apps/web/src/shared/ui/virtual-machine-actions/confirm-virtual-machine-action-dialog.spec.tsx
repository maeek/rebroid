import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { ConfirmVirtualMachineActionDialog } from './confirm-virtual-machine-action-dialog'

describe('ConfirmVirtualMachineActionDialog', () => {
  it('renders nothing while no action is chosen', () => {
    render(
      <ConfirmVirtualMachineActionDialog
        action={null}
        machineName='build'
        machines={[]}
        onConfirm={vi.fn()}
        onOpenChange={vi.fn()}
      />
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each([
    ['force-off', 'Force off build?', 'Force off'],
    ['reset', 'Reset build?', 'Reset']
  ] as const)('asks before %s, says unsaved guest data is lost and closes once confirmed', (action, title, confirm) => {
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()
    render(
      <ConfirmVirtualMachineActionDialog
        action={action}
        machineName='build'
        machines={[]}
        onConfirm={onConfirm}
        onOpenChange={onOpenChange}
      />
    )
    expect(screen.getByRole('dialog', { name: title })).toHaveTextContent('Unsaved work will be lost.')
    expect(onConfirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: confirm }))
    expect(onConfirm).toHaveBeenCalledWith(action)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('closes on cancel without confirming', () => {
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()
    render(
      <ConfirmVirtualMachineActionDialog
        action='reset'
        machineName='build'
        machines={[]}
        onConfirm={onConfirm}
        onOpenChange={onOpenChange}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('speaks Polish', () => {
    renderWithLocale(
      <ConfirmVirtualMachineActionDialog
        action='force-off'
        machineName='build'
        machines={[]}
        onConfirm={vi.fn()}
        onOpenChange={vi.fn()}
      />,
      'pl'
    )
    expect(screen.getByRole('dialog', { name: 'Wymusić wyłączenie build?' })).toBeInTheDocument()
  })
})

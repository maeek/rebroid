import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { defaultStep } from '../../editor/builder-utils'
import { AutomationStepSettingsDialog } from './automation-step-dialogs'

const renderDialog = (id: string) => {
  const onApply = vi.fn()
  render(
    <AutomationStepSettingsDialog
      open
      step={{ ...defaultStep('debug.log', 1), id }}
      takenIds={new Set(['other'])}
      onOpenChange={() => {}}
      onApply={onApply}
    />
  )
  const input = screen.getByLabelText('Step ID')
  const apply = screen.getByRole('button', { name: 'Apply' })
  return { input, apply, onApply }
}

describe('AutomationStepSettingsDialog', () => {
  it('refuses an ID that another step uses', () => {
    const { input, apply, onApply } = renderDialog('mine')
    fireEvent.change(input, { target: { value: ' other ' } })
    expect(screen.getByText('Another step already uses this ID.')).toBeTruthy()
    expect(apply).toHaveProperty('disabled', true)
    fireEvent.click(apply)
    expect(onApply).not.toHaveBeenCalled()
  })

  it('refuses to clear an ID that is set, and applies a trimmed new one', () => {
    const { input, apply, onApply } = renderDialog('mine')
    fireEvent.change(input, { target: { value: '  ' } })
    expect(apply).toHaveProperty('disabled', true)
    fireEvent.change(input, { target: { value: ' renamed ' } })
    fireEvent.click(apply)
    expect(onApply).toHaveBeenCalledWith('renamed')
  })

  it('refuses an ID longer than the server accepts', () => {
    const { input, apply } = renderDialog('mine')
    fireEvent.change(input, { target: { value: 'x'.repeat(121) } })
    expect(screen.getByText('Use 120 characters or fewer.')).toBeTruthy()
    expect(apply).toHaveProperty('disabled', true)
  })

  it('lets a step without an ID keep a generated one', () => {
    const { apply, onApply } = renderDialog('')
    fireEvent.click(apply)
    expect(onApply).toHaveBeenCalledWith('')
  })
})

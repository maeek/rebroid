import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FieldChangesProvider } from './field-changes'
import { FormField } from './form-field'
import { FormLoadingContext } from './form-loading-boundary'
import { Input } from './input'

describe('saved field comparisons', () => {
  it('clears on revert and acknowledged save, and retains edits while the baseline is unchanged', () => {
    const field = (value: number, saved: number, loading = false) => (
      <FieldChangesProvider
        value={{ settings: { temperature: value } }}
        baseline={{ settings: { temperature: saved } }}
      >
        <FormLoadingContext.Provider value={loading}>
          <FormField
            layout='horizontal'
            label='Temperature'
            field={['settings', 'temperature']}
          >
            <Input
              value={value}
              readOnly
            />
          </FormField>
        </FormLoadingContext.Provider>
      </FieldChangesProvider>
    )
    const { rerender } = render(field(1, 1))
    const control = screen.getByRole('textbox', { name: 'Temperature' })
    expect(control).not.toHaveAccessibleDescription('Unsaved change')
    rerender(field(0, 1))
    expect(control).toHaveAccessibleDescription('Unsaved change')
    rerender(field(0, 1))
    expect(control).toHaveAccessibleDescription('Unsaved change')
    rerender(field(1, 1))
    expect(control).not.toHaveAccessibleDescription('Unsaved change')
    rerender(field(0, 0))
    expect(control).not.toHaveAccessibleDescription('Unsaved change')
    rerender(field(1, 0, true))
    expect(screen.queryByText('Unsaved change')).toBeNull()
  })
})

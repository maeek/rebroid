import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UnsavedChangesBar } from './unsaved-changes-bar'

const region = () => screen.queryByRole('region', { name: 'Unsaved changes' })

describe('UnsavedChangesBar', () => {
  beforeEach(() => vi.useFakeTimers())

  it('keeps Discard available while another operation blocks saving', () => {
    const onDiscard = vi.fn()
    render(
      <UnsavedChangesBar
        changeCount={2}
        disabled
        onDiscard={onDiscard}
      />
    )

    expect(region()).toHaveTextContent('2 unsaved changes')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(onDiscard).toHaveBeenCalledOnce()
  })
})

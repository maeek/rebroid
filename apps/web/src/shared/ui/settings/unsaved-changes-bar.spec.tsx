import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { SLOW_SAVE_MS, UnsavedChangesBar } from './unsaved-changes-bar'

const region = () => screen.queryByRole('region', { name: 'Unsaved changes' })

describe('UnsavedChangesBar', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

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

  it('offers to hide only once a save runs long', async () => {
    render(
      <UnsavedChangesBar
        changeCount={1}
        saving
        onDiscard={() => {}}
      />
    )

    expect(region()).toHaveTextContent('Saving changes…')
    expect(screen.getByRole('button', { name: 'Save changes' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Hide' })).toBeNull()

    await act(async () => vi.advanceTimersByTimeAsync(SLOW_SAVE_MS))
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(region()).toBeNull()
  })

  it('stays hidden through a successful save and returns after a failed one', async () => {
    const view = (props: { saving: boolean; saved: boolean; changeCount: number }) => (
      <UnsavedChangesBar
        {...props}
        onDiscard={() => {}}
      />
    )
    const { rerender } = render(view({ saving: true, saved: false, changeCount: 1 }))
    await act(async () => vi.advanceTimersByTimeAsync(SLOW_SAVE_MS))
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))

    rerender(view({ saving: false, saved: true, changeCount: 0 }))
    expect(region()).toBeNull()

    rerender(view({ saving: false, saved: false, changeCount: 1 }))
    expect(region()).toHaveTextContent('1 unsaved change')
    rerender(view({ saving: true, saved: false, changeCount: 1 }))
    await act(async () => vi.advanceTimersByTimeAsync(SLOW_SAVE_MS))
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    rerender(view({ saving: false, saved: false, changeCount: 1 }))
    expect(region()).toHaveTextContent('1 unsaved change')
    expect(screen.getByRole('button', { name: 'Discard' })).toBeEnabled()
  })

  it('confirms a save once, without a second Saved label', () => {
    render(
      <UnsavedChangesBar
        changeCount={0}
        saved
        onDiscard={() => {}}
      />
    )

    expect(screen.getByText('Changes saved')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()
    expect(screen.queryByText('Saved')).toBeNull()
  })

  it.each([
    [1, '1 niezapisana zmiana'],
    [3, '3 niezapisane zmiany'],
    [5, '5 niezapisanych zmian'],
    [22, '22 niezapisane zmiany']
  ])('counts %i changes with the Polish plural form', (changeCount, label) => {
    renderWithLocale(
      <UnsavedChangesBar
        changeCount={changeCount}
        onDiscard={() => {}}
      />,
      'pl'
    )

    expect(screen.getByRole('region', { name: 'Niezapisane zmiany' })).toHaveTextContent(label)
  })
})

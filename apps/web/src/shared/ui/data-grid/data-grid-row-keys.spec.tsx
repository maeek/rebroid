import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { handleRowKeyDown, isRowMoveKey, type RowKeyActions } from './data-grid-row-keys'

const renderRow = ({ opensWithSpace = false }: Partial<Pick<RowKeyActions, 'opensWithSpace'>> = {}) => {
  const actions = { move: vi.fn(), moveSideways: vi.fn(() => false), open: vi.fn(), opensWithSpace }
  render(
    <table>
      <tbody>
        <tr
          tabIndex={0}
          onKeyDown={event => handleRowKeyDown(event, actions)}
        >
          <td>
            <input />
            <button type='button'>Action</button>
          </td>
        </tr>
      </tbody>
    </table>
  )
  return { actions, row: screen.getByRole('row') }
}

/** Presses a key and says whether the row kept it from the browser. */
const press = (element: HTMLElement, key: string, options = {}) => !fireEvent.keyDown(element, { key, ...options })

describe('handleRowKeyDown', () => {
  it.each([
    ['ArrowDown', 1],
    ['j', 1],
    ['ArrowUp', -1],
    ['k', -1]
  ])('moves with %s', (key, step) => {
    const { actions, row } = renderRow()
    expect(press(row, key)).toBe(true)
    expect(actions.move).toHaveBeenCalledWith(row, step)
  })

  it('leaves a sideways key that nothing used to the browser, which scrolls the table', () => {
    const { actions, row } = renderRow()
    expect(press(row, 'ArrowRight')).toBe(false)
    actions.moveSideways.mockReturnValue(true)
    expect(press(row, 'ArrowLeft')).toBe(true)
    expect(actions.moveSideways.mock.calls).toEqual([
      [row, 1],
      [row, -1]
    ])
  })

  it('keeps nothing from the browser for a key without an action', () => {
    const { row } = renderRow()
    expect(press(row, 'x')).toBe(false)
    expect(press(row, 'Escape')).toBe(false)
  })

  it('leaves keys to a field in the row, and those with a modifier to the browser', () => {
    const { actions, row } = renderRow()
    expect(press(screen.getByRole('textbox'), 'j')).toBe(false)
    expect(press(row, 'j', { ctrlKey: true })).toBe(false)
    expect(actions.move).not.toHaveBeenCalled()
  })

  it('opens from the row itself, and with Space only where rows are activated', () => {
    const { actions, row } = renderRow()
    expect(press(row, ' ')).toBe(false)
    press(screen.getByRole('button'), 'Enter')
    expect(actions.open).not.toHaveBeenCalled()
    actions.opensWithSpace = true
    expect(press(row, ' ')).toBe(true)
    expect(press(row, 'Enter')).toBe(true)
    expect(actions.open).toHaveBeenCalledTimes(2)
  })
})

it('knows the keys that move between rows', () => {
  expect(['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'j', 'k'].every(isRowMoveKey)).toBe(true)
  expect(isRowMoveKey('Enter')).toBe(false)
})

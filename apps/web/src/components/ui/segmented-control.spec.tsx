import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SegmentedControl } from './segmented-control'

const options = ['privileged', 'restricted', 'hardened'].map(value => ({ value, label: value }))
const optionWidth = 100
let resized: () => void = () => {}

const control = (value: string) => (
  <SegmentedControl
    aria-label='Profile'
    value={value}
    options={options}
    onValueChange={() => {}}
  />
)

// eslint-disable-next-line testing-library/no-node-access -- The highlight is decoration, so no role finds it.
const highlightOf = (group: HTMLElement) => group.querySelector<HTMLElement>(':scope > span[aria-hidden="true"]')!

/** jsdom lays nothing out, so the options stand in one row of equal cells. */
const columnOf = (element: HTMLElement) =>
  element.role === 'radio' ? options.findIndex(option => option.value === element.textContent) : 0

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  const widthOf = (element: HTMLElement) => (element.role === 'radiogroup' ? 3 * optionWidth : optionWidth)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return widthOf(this)
  })
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    return columnOf(this) * optionWidth
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(columnOf(this) * optionWidth, 0, widthOf(this), 36)
  })
  const computedStyle = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const style = computedStyle(element, pseudo)
    if (element.role === 'radiogroup') Object.defineProperty(style, 'width', { value: `${3 * optionWidth}px` })
    return style
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('SegmentedControl', () => {
  it('moves one highlight to the chosen option', () => {
    const { rerender } = render(control('privileged'))
    const group = screen.getByRole('radiogroup', { name: 'Profile' })
    expect(group.dataset.highlight).toBe('ready')
    expect(highlightOf(group).style.translate).toBe('0px')

    rerender(control('hardened'))
    expect(highlightOf(group).style.translate).toMatch(/^200px\b/)
    expect(highlightOf(group).style.width).toBe('100px')
  })

  it('lets a slide go on when a resize leaves its target where it is', () => {
    const { rerender } = render(control('privileged'))
    const highlight = highlightOf(screen.getByRole('radiogroup', { name: 'Profile' }))
    rerender(control('hardened'))

    const transitions: string[] = []
    const observer = new MutationObserver(records => transitions.push(...records.map(record => record.type)))
    observer.observe(highlight, { attributes: true, attributeFilter: ['style'] })
    act(() => resized())
    transitions.push(...observer.takeRecords().map(record => record.type))
    observer.disconnect()
    expect(transitions).toEqual([])
  })

  it('draws no hairlines and no accent when it says which view is open', () => {
    render(
      <SegmentedControl
        aria-label='Profile'
        look='view'
        value='privileged'
        options={options}
        onValueChange={() => {}}
      />
    )
    expect(screen.getAllByRole('radio').filter(option => 'divided' in option.dataset)).toEqual([])
    const group = screen.getByRole('radiogroup', { name: 'Profile' })
    expect(group.dataset.highlight).toBe('ready')
    expect(highlightOf(group).className).not.toContain('primary')
  })

  it('draws a hairline only between two options that are not chosen', () => {
    const { rerender } = render(control('privileged'))
    const divided = () =>
      screen
        .getAllByRole('radio')
        .filter(option => 'divided' in option.dataset)
        .map(option => option.textContent)
    expect(divided()).toEqual(['hardened'])
    rerender(control('restricted'))
    expect(divided()).toEqual([])
    rerender(control('hardened'))
    expect(divided()).toEqual(['restricted'])
  })
})

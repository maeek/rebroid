import { fireEvent } from '@testing-library/react'

/** What a browser does with `5-` in a number field: jsdom takes no text there and never reports bad input. */
export const typeNoNumber = (field: HTMLElement) => {
  Object.defineProperty(field, 'validity', { configurable: true, value: { badInput: true } })
  fireEvent.input(field, { target: { value: '' } })
}

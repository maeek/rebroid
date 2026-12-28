import type { KeyboardEvent } from 'react'

/** For a checkbox in a form that deletes: Enter on it would press the submit button, and it has the focus at first. */
export const ignoreEnter = (event: KeyboardEvent) => {
  if (event.key === 'Enter') event.preventDefault()
}

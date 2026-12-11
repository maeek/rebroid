'use client'

import { useState } from 'react'

const sameValues = (previous: readonly unknown[], next: readonly unknown[]) =>
  previous.length === next.length && previous.every((value, index) => Object.is(value, next[index]))

/**
 * Calls `onChange` during render when any of `values` changes, so state that resets with a prop updates in the same
 * render instead of after an extra effect pass. React's "adjusting state when a prop changes" pattern:
 * https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes
 *
 * `onChange` may only set state of the calling component. It does not run on the first render.
 */
export const useValueChange = (values: readonly unknown[], onChange: () => void) => {
  const [previous, setPrevious] = useState(values)
  if (!sameValues(previous, values)) {
    setPrevious(values)
    onChange()
  }
}

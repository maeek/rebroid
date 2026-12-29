'use client'

import { useEffect, useRef, useState } from 'react'

/** Moves focus to what the last attempt to save marked, which may be far from the button. */
export const useFocusOnProblem = () => {
  const root = useRef<HTMLDivElement>(null)
  const [attempts, setAttempts] = useState(0)
  useEffect(() => {
    if (attempts === 0) return
    root.current?.querySelector<HTMLElement>('[data-save-failure], [aria-invalid="true"]')?.focus()
  }, [attempts])
  return { root, focusProblem: () => setAttempts(count => count + 1) }
}

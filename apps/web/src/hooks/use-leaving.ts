'use client'

import { useState } from 'react'

/** The easing of what enters and leaves, as `--ease-out-strong` in globals.css. */
export const easeOutStrong = 'cubic-bezier(0.23, 1, 0.32, 1)'

/**
 * Keeps what a component showed last after it has become null, so that it can move out of view. Call `gone` when it
 * has. `value` must come from the props: a value made in the same render would be new in every one.
 */
export const useLeaving = <Value>(value: Value | null) => {
  const [last, setLast] = useState(value)
  if (value !== null && value !== last) setLast(() => value)
  return { shown: value ?? last, leaving: value === null && last !== null, gone: () => setLast(null) }
}

/** Runs an animation, unless the person wants no motion. Null where there is none, so the end state comes at once. */
export const animateIfAllowed = (
  element: HTMLElement,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions
): Animation | null => {
  // Not in jsdom.
  if (typeof element.animate !== 'function') return null
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  return element.animate(keyframes, options)
}

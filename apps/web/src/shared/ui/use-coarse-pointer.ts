'use client'

import { useSyncExternalStore } from 'react'

/** Matches the `touch` CSS variant: a wide screen with a mouse or trackpad, such as Samsung DeX, is not touch-first. */
export const coarsePointerQuery = '(pointer: coarse) and (not ((any-pointer: fine) and (width >= 64rem)))'

const queryCoarsePointer = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia(coarsePointerQuery) : undefined

const subscribe = (onChange: () => void) => {
  const query = queryCoarsePointer()
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

const getSnapshot = () => queryCoarsePointer()?.matches ?? false
const getServerSnapshot = () => false

/** True when the primary pointer is a finger; touch-first gestures such as long-press selection key off it. */
export const useCoarsePointer = () => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

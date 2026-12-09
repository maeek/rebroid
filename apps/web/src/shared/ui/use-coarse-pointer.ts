'use client'

import { useSyncExternalStore } from 'react'

const queryCoarsePointer = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : undefined

const subscribe = (onChange: () => void) => {
  const query = queryCoarsePointer()
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

const getSnapshot = () => queryCoarsePointer()?.matches ?? false
const getServerSnapshot = () => false

/** True when the primary pointer is a finger; touch-first gestures such as long-press selection key off it. */
export const useCoarsePointer = () => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

'use client'

import { useSyncExternalStore } from 'react'

const phoneViewport = '(max-width: 639.98px)'

const queryPhoneViewport = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia(phoneViewport) : undefined

const subscribe = (onChange: () => void) => {
  const query = queryPhoneViewport()
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

const getSnapshot = () => queryPhoneViewport()?.matches ?? false
const getServerSnapshot = () => false

/** True below the `sm` breakpoint, where long lists load more as they scroll instead of paging. */
export const usePhoneViewport = () => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

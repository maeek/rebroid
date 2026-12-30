import { useMemo, useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()
let restore: (() => void) | undefined

const watchHistory = () => {
  const { history } = window
  const { pushState, replaceState } = history
  const announce =
    (write: History['pushState']): History['pushState'] =>
    (...change) => {
      write.apply(history, change)
      for (const listener of listeners) listener()
    }
  history.pushState = announce(pushState)
  history.replaceState = announce(replaceState)
  return () => {
    history.pushState = pushState
    history.replaceState = replaceState
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  restore ??= watchHistory()
  window.addEventListener('popstate', listener)
  return () => {
    window.removeEventListener('popstate', listener)
    listeners.delete(listener)
    if (listeners.size) return
    restore?.()
    restore = undefined
  }
}

/**
 * `useSearchParams` for a mock of `next/navigation` in a spec that changes the filters of a list: it follows the
 * address, as Next.js does. Start each test with `openAddress`.
 */
export const useAddressSearchParams = () => {
  const search = useSyncExternalStore(subscribe, () => window.location.search)
  return useMemo(() => new URLSearchParams(search), [search])
}

/** `usePathname` in the same way, for a list that names its open row there. */
export const useAddressPathname = () => useSyncExternalStore(subscribe, () => window.location.pathname)

export const openAddress = (address = '/') => window.history.replaceState(null, '', address)

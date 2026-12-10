'use client'

import { useSyncExternalStore } from 'react'

/** The widths where the mobile navigation shows and a takeover bar sits in its place (mobile-chrome-takeover.module.css). */
const mobileChromeViewport = '(width < 64rem)'

const queryViewport = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia(mobileChromeViewport) : undefined

const subscribe = (onChange: () => void) => {
  const query = queryViewport()
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

/**
 * True where a takeover bar replaces the mobile navigation. A bar rendered inside a size container must then portal to
 * the body, because the container, not the screen, would anchor its fixed position.
 */
export const useMobileChromeTakeover = () =>
  useSyncExternalStore(
    subscribe,
    () => queryViewport()?.matches ?? false,
    () => false
  )

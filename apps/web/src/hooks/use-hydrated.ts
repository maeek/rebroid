'use client'

import { useSyncExternalStore } from 'react'

const subscribe = () => () => {}
const clientSnapshot = () => true
const serverSnapshot = () => false

/**
 * False on the server and during hydration, true afterwards. Lets a component read browser-only state (storage,
 * cookies) during render without a hydration mismatch or an extra effect pass.
 */
export const useHydrated = () => useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot)

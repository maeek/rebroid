'use client'

import { useSyncExternalStore } from 'react'

const minute = 60_000
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

const subscribe = (onChange: () => void) => {
  listeners.add(onChange)
  timer ??= setInterval(() => listeners.forEach(listener => listener()), minute)
  return () => {
    listeners.delete(onChange)
    if (listeners.size === 0) {
      clearInterval(timer)
      timer = undefined
    }
  }
}

const read = () => Math.floor(Date.now() / minute) * minute
const readServer = () => null

/** The current time rounded to the minute, shared by every subscriber; `null` on the server and during hydration. */
export const useMinuteClock = () => useSyncExternalStore(subscribe, read, readServer)

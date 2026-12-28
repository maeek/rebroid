import { useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()
/** What was chosen while the browser refused to store it, by key. It wins over an older stored value and lasts until reload. */
const memory = new Map<string, string>()

const subscribe = (onChange: () => void) => {
  listeners.add(onChange)
  window.addEventListener('storage', onChange)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onChange)
  }
}

const read = (key: string) => {
  try {
    return memory.get(key) ?? window.localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Remembers a preference in this browser. Storage can be blocked or full, and the preference then lasts for this page only. */
export const storeChoice = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value)
    memory.delete(key)
  } catch {
    memory.set(key, value)
  }
  for (const listener of listeners) listener()
}

/** What this browser remembers under a key, as text. Null until its storage is read. */
export const useStoredText = (key: string) =>
  useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null
  )

/**
 * A stored choice between a few values: `initial` until the browser's storage is read, and while the stored value is
 * not among `values`, such as a connection that was deleted.
 */
export const useStoredChoice = <Value extends string>(key: string, values: readonly Value[], initial: Value) => {
  const stored = useStoredText(key)
  const choice = values.find(value => value === stored) ?? initial
  return [choice, (next: Value) => storeChoice(key, next)] as const
}

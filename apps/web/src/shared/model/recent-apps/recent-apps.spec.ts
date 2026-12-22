import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { notifyRecentAppsUpdated, onRecentAppsUpdated } from './recent-apps'

/** Channels as in a browser: a message reaches every open channel of the name but the one that sent it. */
class FakeChannel {
  static open = new Set<FakeChannel>()
  onmessage: (() => void) | null = null
  constructor(readonly name: string) {
    FakeChannel.open.add(this)
  }
  postMessage() {
    for (const channel of FakeChannel.open) if (channel !== this && channel.name === this.name) channel.onmessage?.()
  }
  close() {
    FakeChannel.open.delete(this)
  }
}

beforeEach(() => {
  FakeChannel.open.clear()
  vi.stubGlobal('BroadcastChannel', FakeChannel)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('tells the listeners of this tab once, and the other tabs', async () => {
  // Another copy of the module is another tab.
  vi.resetModules()
  const otherTab = await import('./recent-apps')
  const here = vi.fn()
  const there = vi.fn()
  const stops = [onRecentAppsUpdated(here), onRecentAppsUpdated(here), otherTab.onRecentAppsUpdated(there)]

  notifyRecentAppsUpdated()
  expect(here).toHaveBeenCalledTimes(1)
  expect(there).toHaveBeenCalledTimes(1)
  otherTab.notifyRecentAppsUpdated()
  expect(here).toHaveBeenCalledTimes(2)
  expect(there).toHaveBeenCalledTimes(2)

  for (const stop of stops) stop()
  expect(FakeChannel.open.size).toBe(0)
  notifyRecentAppsUpdated()
  expect(here).toHaveBeenCalledTimes(2)
  expect(FakeChannel.open.size).toBe(0)
})

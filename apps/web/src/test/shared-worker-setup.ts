import { AsyncLocalStorage } from 'node:async_hooks'
import { resetAnimationFrameScheduler } from '@base-ui/utils/useAnimationFrame'
import argon2 from 'argon2'
import { afterEach } from 'vitest'

// Test files share workers (`isolate: false`), so this runs before each file and undoes what one file leaves for the
// next.

// Without a path, a test that opens the database would use the one of the checkout, which is somebody's own data.
process.env.WEB_DATABASE_PATH = ':memory:'

// The real cost of a password hash would be a third of the time of the server tests.
const hashingKey = Symbol.for('rebroid.test.hash')
const hashing = argon2 as typeof argon2 & { [hashingKey]?: typeof argon2.hash }
const realHash = (hashing[hashingKey] ??= argon2.hash)
argon2.hash = ((password: string, options: object) =>
  realHash(password, { ...options, memoryCost: 1024, timeCost: 1 })) as typeof argon2.hash

resetAnimationFrames()

// jsdom keeps one window, document, address and storage for the worker.
if (typeof document !== 'undefined') {
  restoreBrowserGlobals()
  document.head.replaceChildren()
  document.body.replaceChildren()
  for (const { name } of [...document.documentElement.attributes]) document.documentElement.removeAttribute(name)
  for (const { name } of [...document.body.attributes]) document.body.removeAttribute(name)
  localStorage.clear()
  sessionStorage.clear()
  history.replaceState(null, '', '/')
}

// A test that fakes timers can strand an animation frame, and the next test would wait on it forever.
afterEach(resetAnimationFrames)

function resetAnimationFrames() {
  // Base UI queues its frames on one scheduler per process.
  resetAnimationFrameScheduler()
  if (typeof document !== 'undefined') restartJsdomAnimationFrames()
}

type JsdomWindow = Window & {
  _document: unknown
  _renderingScheduler: { cancelFrame(document: unknown): void }
}

/**
 * jsdom runs animation frames from one `setTimeout` per window. Faking timers while a frame is pending strands that
 * timer on the fake clock, and no `requestAnimationFrame` callback runs again in the worker. Start a new scheduler and
 * cancel the callbacks still queued.
 */
function restartJsdomAnimationFrames() {
  const window = (globalThis as typeof globalThis & { jsdom: { window: JsdomWindow } }).jsdom.window
  const { _renderingScheduler: previous } = window
  // Stop its timer if it still runs, so it cannot fire an extra frame into the next test.
  previous.cancelFrame(window._document)
  const Scheduler = previous.constructor as new (document: unknown) => JsdomWindow['_renderingScheduler']
  window._renderingScheduler = new Scheduler(window._document)
  const lastHandle = window.requestAnimationFrame(() => undefined)
  const clearedKey = Symbol.for('rebroid.test.clearedAnimationFrames')
  const cleared = window as JsdomWindow & { [clearedKey]?: number }
  for (let handle = (cleared[clearedKey] ?? 0) + 1; handle <= lastHandle; handle += 1)
    window.cancelAnimationFrame(handle)
  cleared[clearedKey] = lastHandle
}

/**
 * Puts back the properties of `window`, `document` and `navigator` as the worker's first file found them, undoing
 * `Object.defineProperty` and assignments such as `window.innerWidth = 500` from earlier files.
 */
function restoreBrowserGlobals() {
  const baselineKey = Symbol.for('rebroid.test.browserGlobals')
  const store = globalThis as typeof globalThis & { [baselineKey]?: Map<object, Map<PropertyKey, PropertyDescriptor>> }
  const baseline = (store[baselineKey] ??= new Map(
    [globalThis, document, navigator].map(target => [
      target,
      new Map(Reflect.ownKeys(target).map(key => [key, Object.getOwnPropertyDescriptor(target, key)!]))
    ])
  ))
  for (const [target, descriptors] of baseline) {
    // `window` is the global object here; only `document` and `navigator` lose properties added since.
    if (target !== globalThis) {
      for (const key of Reflect.ownKeys(target)) if (!descriptors.has(key)) Reflect.deleteProperty(target, key)
    }
    for (const [key, descriptor] of descriptors) {
      const current = Object.getOwnPropertyDescriptor(target, key)
      if (current && !current.configurable) continue
      if (!current || !sameDescriptor(current, descriptor)) Object.defineProperty(target, key, descriptor)
    }
  }
}

function sameDescriptor(left: PropertyDescriptor, right: PropertyDescriptor) {
  return left.value === right.value && left.get === right.get && left.set === right.set
}

// Next keeps its request storage on globalThis and builds it from `globalThis.AsyncLocalStorage`, which its server
// runtime installs. Without it, the first file to load Next leaves a stand-in that throws for every later file.
const nextGlobals = globalThis as typeof globalThis & { AsyncLocalStorage?: typeof AsyncLocalStorage }
nextGlobals.AsyncLocalStorage ??= AsyncLocalStorage

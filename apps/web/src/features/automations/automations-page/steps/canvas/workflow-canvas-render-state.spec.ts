import { describe, expect, it } from 'vitest'
import { createDropTargetStore } from './workflow-canvas-render-state'

describe('createDropTargetStore', () => {
  it('notifies only when the target changes', () => {
    const store = createDropTargetStore()
    let calls = 0
    store.subscribe(() => {
      calls += 1
    })
    store.set('edge-1')
    store.set('edge-1')
    store.set(null)
    expect(store.get()).toBeNull()
    expect(calls).toBe(2)
  })
})

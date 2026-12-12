import { describe, expect, it } from 'vitest'
import { createDropTargetStore, reuseUnchanged, sideHandles } from './workflow-canvas-render-state'

type Item = { id: string; value: number }
const same = (a: Item, b: Item) => a.value === b.value

describe('reuseUnchanged', () => {
  it('keeps the previous list when nothing changed', () => {
    const previous = [
      { id: 'a', value: 1 },
      { id: 'b', value: 2 }
    ]
    expect(
      reuseUnchanged(
        previous,
        previous.map(item => ({ ...item })),
        same
      )
    ).toBe(previous)
  })

  it('replaces only the items that changed', () => {
    const previous = [
      { id: 'a', value: 1 },
      { id: 'b', value: 2 }
    ]
    const next = reuseUnchanged(
      previous,
      [
        { id: 'a', value: 1 },
        { id: 'b', value: 3 },
        { id: 'c', value: 4 }
      ],
      same
    )
    expect(next[0]).toBe(previous[0])
    expect(next[1]).toEqual({ id: 'b', value: 3 })
    expect(next).toHaveLength(3)
  })
})

describe('sideHandles', () => {
  it('centres a connection point on each side of the node', () => {
    const centres = sideHandles(280, 100).map(handle => [
      handle.id,
      handle.x + (handle.width ?? 0) / 2,
      handle.y + (handle.height ?? 0) / 2
    ])
    expect(centres).toEqual([
      ['top', 140, 0],
      ['right', 280, 50],
      ['bottom', 140, 100],
      ['left', 0, 50]
    ])
  })
})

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

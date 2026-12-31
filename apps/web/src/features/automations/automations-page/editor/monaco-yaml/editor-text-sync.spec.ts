import { describe, expect, it } from 'vitest'
import { createEditorTextSync } from './editor-text-sync'

describe('createEditorTextSync', () => {
  it('takes a value from outside the editor, such as an undo', () => {
    const sync = createEditorTextSync('start')
    sync.edited('typed')
    sync.received('typed')
    expect(sync.received('start')).toBe(true)
    // The editor announces the text it was just given.
    expect(sync.edited('start')).toBe(false)
    expect(sync.received('typed')).toBe(true)
  })

  it('reports text that returns to what the parent still shows', () => {
    const sync = createEditorTextSync('a')
    sync.edited('ab')
    expect(sync.edited('a')).toBe(true)
    expect(sync.received('ab')).toBe(false)
    expect(sync.received('a')).toBe(false)
  })
})

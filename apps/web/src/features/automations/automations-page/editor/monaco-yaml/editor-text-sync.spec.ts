import { describe, expect, it } from 'vitest'
import { createEditorTextSync } from './editor-text-sync'

describe('createEditorTextSync', () => {
  it('keeps what was typed since when the parent renders older text', () => {
    const sync = createEditorTextSync('')
    expect(sync.edited('a')).toBe(true)
    expect(sync.edited('ab')).toBe(true)
    expect(sync.received('a')).toBe(false)
    expect(sync.edited('abc')).toBe(true)
    expect(sync.received('abc')).toBe(false)
  })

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

  it('forgets skipped renders once the parent has the latest text', () => {
    const sync = createEditorTextSync('')
    sync.edited('a')
    sync.edited('ab')
    sync.received('ab')
    expect(sync.received('a')).toBe(true)
  })
})

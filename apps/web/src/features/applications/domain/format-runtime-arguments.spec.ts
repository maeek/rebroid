import { describe, expect, it } from 'vitest'
import { formatRuntimeArguments } from './format-runtime-arguments'

describe('runtime argument display', () => {
  it('quotes whitespace, shell expansions, and apostrophes as literal arguments', () => {
    expect(formatRuntimeArguments('name="My device" value="$HOME; echo hello" owner="it\'s mine"')).toBe(
      ["'name=My device'", "'value=$HOME; echo hello'", "'owner=it'\"'\"'s mine'"].join(' \\\n')
    )
  })
})

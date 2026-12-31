import { describe, expect, it } from 'vitest'
import { changedDetails, draftFromMachine, tagProblem, validateDraft } from './machine-details-draft'

const machine = {
  name: 'build-ubuntu',
  displayName: 'Build server',
  icon: 'ubuntu' as const,
  color: 'teal' as const,
  tags: ['ci'],
  note: 'Nightly'
}

describe('machine details draft', () => {
  it('clears the icon and the note', () => {
    expect(changedDetails(machine, { ...draftFromMachine(machine), icon: null, note: '' })).toEqual({
      icon: null,
      note: ''
    })
  })

  it('checks the display name, tag count and note length against the limits', () => {
    const draft = draftFromMachine(machine)
    expect(validateDraft(draft)).toEqual({})
    expect(validateDraft({ ...draft, displayName: 'n'.repeat(65) })).toEqual({ displayName: 'tooLong' })
    expect(validateDraft({ ...draft, displayName: `${'n'.repeat(64)}  ` })).toEqual({})
    expect(validateDraft({ ...draft, tags: Array.from({ length: 21 }, (_, i) => `t${i}`) })).toEqual({
      tags: 'tooMany'
    })
    expect(validateDraft({ ...draft, note: 'x'.repeat(2000) })).toEqual({})
    expect(validateDraft({ ...draft, note: 'x'.repeat(2001) })).toEqual({ note: 'tooLong' })
  })

  it('refuses a tag that is too long or one past the limit, and allows repeats and blanks to pass quietly', () => {
    expect(tagProblem('t'.repeat(32), [])).toBeNull()
    expect(tagProblem('t'.repeat(33), [])).toBe('tooLong')
    expect(
      tagProblem(
        'new',
        Array.from({ length: 20 }, (_, i) => `t${i}`)
      )
    ).toBe('tooMany')
    expect(
      tagProblem(
        't1',
        Array.from({ length: 20 }, (_, i) => `t${i}`)
      )
    ).toBeNull()
    expect(tagProblem('   ', [])).toBeNull()
  })
})

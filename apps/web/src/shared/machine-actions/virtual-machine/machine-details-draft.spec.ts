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
  it('starts from the stored details, or the libvirt name when none is stored', () => {
    expect(draftFromMachine(machine)).toEqual({
      displayName: 'Build server',
      icon: 'ubuntu',
      color: 'teal',
      tags: ['ci'],
      note: 'Nightly'
    })
    expect(draftFromMachine({ ...machine, displayName: null }).displayName).toBe('build-ubuntu')
  })

  it('sends nothing when nothing changed', () => {
    expect(changedDetails(machine, draftFromMachine(machine))).toEqual({})
  })

  it('sends only the changed fields', () => {
    const draft = { ...draftFromMachine(machine), displayName: ' Builder ', tags: ['ci', 'linux'] }
    expect(changedDetails(machine, draft)).toEqual({ displayName: 'Builder', tags: ['ci', 'linux'] })
  })

  it('stores no display name for an empty name or the libvirt name', () => {
    const draft = draftFromMachine(machine)
    expect(changedDetails(machine, { ...draft, displayName: '  ' })).toEqual({ displayName: null })
    expect(changedDetails(machine, { ...draft, displayName: 'build-ubuntu' })).toEqual({ displayName: null })
    expect(changedDetails({ ...machine, displayName: null }, { ...draft, displayName: 'build-ubuntu' })).toEqual({})
  })

  it('sends a chosen color, and null for the automatic one', () => {
    const draft = draftFromMachine(machine)
    expect(changedDetails(machine, { ...draft, color: 'pink' })).toEqual({ color: 'pink' })
    expect(changedDetails(machine, { ...draft, color: null })).toEqual({ color: null })
    const uncolored = { ...machine, color: undefined }
    expect(changedDetails(uncolored, draftFromMachine(uncolored))).toEqual({})
  })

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

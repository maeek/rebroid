import { describe, expect, it } from 'vitest'
import { terminalKeyInput, withCtrl } from './terminal-keys'

describe('terminalKeyInput', () => {
  it('sends the arrows in the form that the program asked for', () => {
    expect(terminalKeyInput('up')).toBe('\u001b[A')
    expect(terminalKeyInput('left', { applicationArrows: true })).toBe('\u001bOD')
    expect(terminalKeyInput('right', { ctrl: true, applicationArrows: true })).toBe('\u001b[1;5C')
  })
})

describe('withCtrl', () => {
  it('leaves alone what has none', () => {
    expect(withCtrl('1')).toBe('1')
    expect(withCtrl('cat')).toBe('cat')
  })
})
